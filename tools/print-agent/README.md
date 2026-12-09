# Tashgheel Print Agent

Local helper that runs on a Windows till PC. Listens on 127.0.0.1:17777 only,
serves the Tashgheel app (`js/print-agent.js`) and prints a rendered ticket to a
named Windows printer through SumatraPDF, with no dialog.

## On a till PC

The build ships as one zip. The manager unzips it and double-clicks
`INSTALL.bat`, once:

- the files are copied to `%LOCALAPPDATA%\TashgheelPrint\app`, so the download
  folder can be deleted afterwards
- a per-user shortcut lands in the Startup folder
  (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`), plus one in the
  Start menu named `Tashgheel Print Agent`
- the tray starts now, and the tray starts the agent

No admin rights, no UAC prompt, no console window, no pairing code to type.

`TashgheelPrintTray.ps1` is the tray and the supervisor: a status line (version,
port), the printers Windows reports, open the log folder, restart the agent,
turn start-with-Windows on or off, and quit (which stops the agent too). If the
agent dies the tray starts it again, up to five times in ten minutes.

`UNINSTALL.bat` stops both processes, removes both shortcuts and deletes
`%LOCALAPPDATA%\TashgheelPrint`, so nothing is left behind. It asks first
unless it is called with `-Silent`.

Nothing is started at boot: a per-user install starts at logon, which is what a
till PC that auto-logs-in does anyway. A Windows service would need admin.

## Package layout (`package/`)

    INSTALL.bat              the one action on a till PC
    UNINSTALL.bat            the one action to remove it
    install.ps1              does the work, Arabic messages, exit code for CI
    uninstall.ps1            the same in reverse
    TashgheelPrintTray.ps1   tray icon and supervisor
    TashgheelPrintCommon.ps1 shared helpers, dot-sourced by the three above
    launch-tray.vbs          starts the tray with no window at all
    launch-agent.vbs         starts the agent with no window at all
    START-PRINT-AGENT.bat    manual start, for support
    README-FIRST.txt         what the manager reads (Arabic first)
    tray.ico                 copied from the repo's icon.ico at build time

## Build and release

`build-and-package.ps1` does the whole thing on a Windows machine and is what
the workflow runs:

1. reads `VERSION` from `agent.js`
2. parses every `.ps1` with the running PowerShell, so a syntax error fails
   before anything is packaged
3. assembles `build/Tashgheel-Print-Agent-<version>/` from `package/`, the built
   exe, `SumatraPDF.exe` and `icon.ico` (as `tray.ico`)
4. runs `tests/package-test.ps1`: install, check the Startup shortcut, check the
   agent answers and no window is visible, pair, then stop everything and start
   again from the Startup shortcut alone (the reboot equivalent), install a
   second time, uninstall, and check that no process, shortcut or file is left
5. zips it, and publishes the release `print-agent-<version>` with `gh` when
   `GH_TOKEN` is set

    powershell -NoProfile -ExecutionPolicy Bypass -File tools/print-agent/build-and-package.ps1

`.github/workflows/build-print-agent.yml` runs by hand from the Actions tab: it
builds the single-file exe on `windows-latest`, then calls the script above.

## What the Windows runner cannot settle

A real reboot, a real logon, the tray icon as the restaurant manager sees it,
and the printer actually printing. The runner proves the startup shortcut, the
process tree, the port, pairing and the uninstall; a till PC settles the rest.

## Build (must match the host Node version)

The single-file exe is a Node SEA: `agent.js` is packed into `node.exe` with the
`NODE_SEA_BLOB` section. The blob carries a V8 code cache tied to the exact Node
version that produced it, so the blob and the host `node.exe` must be the same
release. Generating the blob with a different Node version than the host binary
makes the exe die at startup before any app code runs.

Windows build, reproducible, see `.github/workflows/build-print-agent.yml`:

    npm i postject@1.10.0
    node --experimental-sea-config sea-config.json
    copy node.exe TashgheelPrintAgent.exe
    npx postject TashgheelPrintAgent.exe NODE_SEA_BLOB sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2

Ship `TashgheelPrintAgent.exe` and `SumatraPDF.exe` in the same folder.

## Modes

    TashgheelPrintAgent.exe              run in the background (no window)
    TashgheelPrintAgent.exe --diagnose   environment, printers, last log lines
    TashgheelPrintAgent.exe --selftest   end-to-end loop against a temp copy
    TashgheelPrintAgent.exe --export-test <printer>   print a test page
    TashgheelPrintAgent.exe --open-drawer [printer|ip] [--drawer-pin 2|5]

## Cash drawer

The drawer hangs off the printer's DK (RJ11) port and opens on `ESC p`. It is
a separate 19-byte job from the receipt, which goes out as a PDF through
SumatraPDF, so the pulse has two possible routes:

1. **TCP straight to the printer** (`<ip>:9100`) when the printer has a network
   address: taken from the admin page's printer IP, or read from the Windows
   queue port (`Get-PrinterPort`). This route does not care which driver the
   queue uses, so it still works with Generic / Text Only or a WSD port.
2. **Through the Windows queue as a RAW job** when no address is known. This
   one needs the queue to pass raw ESC/POS bytes through untouched.

The agent waits for the receipt to leave the spooler before it pulses (a RAW
job queued while the page is still streaming is dropped by most printers), and
it returns `drawer: { ok, transport, bytes }` or `drawer: { ok: false, error }`
so the app can say out loud that the drawer did not open instead of failing
silently. `POST /drawer` opens it once with nothing printed; that is what the
"Open the drawer now" button in Admin > Printing calls.

Pin 2 (`ESC p 0 25 250`) is the default; pin 5 (`ESC p 1 25 250`) is a setting.

## Known limitation: the download link in Admin > Printing

The admin page links
`https://github.com/itqansolutions/tashgheel-restaurants-online/releases/latest/download/Tashgheel-Print-Agent.zip`,
and every publish uploads the zip under that unversioned name next to the
versioned one. `releases/latest` means the newest non-prerelease release in the
repo, so the link is only correct while the print agent releases are the only
normal releases here (the `print-test-*` ones are marked prerelease, so they do
not count). If the app itself ever publishes a normal release, that address
would follow it instead and the button would break.

The fix, when it is worth a publish cycle: publish each build to a dedicated
`print-agent-latest` tag whose asset is replaced every time, and point the page
at `releases/download/print-agent-latest/Tashgheel-Print-Agent.zip`.
