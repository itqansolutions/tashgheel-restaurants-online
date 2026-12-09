TASHGHEEL PRINT AGENT - BUILD __VERSION__
==========================================

برنامج الطباعة بتاع تشغيل. بيتثبت مرة واحدة، وبعد كده بيفتح لوحده مع
ويندوز ومش بيفتح أي شباك. بتلاقي أيقونته جنب الساعة.

التثبيت (مرة واحدة)
--------------------
1. فك ضغط الملف في أي مكان على الكمبيوتر.
2. دبل كليك على INSTALL.bat
3. استنى رسالة "تم تثبيت برنامج الطباعة".
4. في البرنامج: Admin > Printing، واضغط "اربط هذا الكمبيوتر".

لو ويندوز قال "Windows protected your PC": اضغط More info ثم Run anyway.
وقبل فك الضغط: كليك يمين على ملف الـ ZIP، Properties، علّم Unblock، OK.

بعد التثبيت
------------
- البرنامج بيفتح لوحده مع ويندوز، من غير ما حد يفتح حاجة.
- الأيقونة جنب الساعة فيها: الحالة، الطابعات اللي على الكمبيوتر،
  فتح مجلد السجلات، إعادة التشغيل، تشغيل مع ويندوز، وإيقاف البرنامج.
- لو قفلت البرنامج من الأيقونة، بيفتح تاني مع أول تسجيل دخول.
- مش محتاج كود ربط تكتبه. الصفحة بتاخده من البرنامج نفسه.

الإزالة
--------
دبل كليك على UNINSTALL.bat (في نفس الفولدر، أو في
%LOCALAPPDATA%\TashgheelPrint\app). بتقفل البرنامج، بتشيل التشغيل التلقائي،
وبتمسح كل ملفاته. مش بيفضل أي أثر.

مش شغال؟
---------
- افتح مجلد السجلات من أيقونة البرنامج جنب الساعة.
- أو من الشباك الأسود:  TashgheelPrintAgent.exe --diagnose
- السجلات: %LOCALAPPDATA%\TashgheelPrint

ملفات الفولدر
--------------
INSTALL.bat                التثبيت (اللي بتدوس عليه)
UNINSTALL.bat              الإزالة
TashgheelPrintAgent.exe    البرنامج نفسه (مش محتاج Node ولا أي حاجة تانية)
SumatraPDF.exe             بيطبع الـ PDF على الطابعة من غير نوافذ
TashgheelPrintTray.ps1     أيقونة شريط المهام
launch-tray.vbs            بيشغل الأيقونة من غير شباك
launch-agent.vbs           بيشغل البرنامج من غير شباك
START-PRINT-AGENT.bat      لتشغيل البرنامج يدويًا (للدعم)
tray.ico                   الأيقونة
README-FIRST.txt           الملف ده

WHAT IT IS (English)
--------------------
A small local helper that prints receipts to a named Windows printer with no
dialog. INSTALL.bat copies it into %LOCALAPPDATA%\TashgheelPrint\app, adds a
per-user shortcut to your Startup folder so it starts with Windows, and starts
it now. No admin rights and no UAC prompt are needed. The tray icon shows the
state, the port and the printers, and can open the log folder, restart, toggle
start-with-Windows and quit. UNINSTALL.bat removes the shortcut, the processes
and every file it created.

It needs no Node and no runtime: the agent is one self-contained exe. It does
use the Edge or Chrome that is already on the PC to render the ticket, and
SumatraPDF.exe (in this folder) to send it to the printer.
