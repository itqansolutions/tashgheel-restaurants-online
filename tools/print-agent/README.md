# Tashgheel Print Agent

Local helper that runs on a Windows till PC. Listens on 127.0.0.1:17777 only,
serves the Tashgheel app (`js/print-agent.js`) and prints a rendered ticket to a
named Windows printer through SumatraPDF, with no dialog.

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

    TashgheelPrintAgent.exe              run in the background (tray)
    TashgheelPrintAgent.exe --diagnose   environment, printers, last log lines
    TashgheelPrintAgent.exe --selftest   end-to-end loop against a temp copy
    TashgheelPrintAgent.exe --export-test <printer>   print a test page
