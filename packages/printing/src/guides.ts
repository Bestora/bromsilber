// Step-by-step printing instructions per printer and operating system, in English and German.
// The facts come from data/printers/*.json and docs/research/printer*.md, which cite the manuals; keep them in step.
// Nothing here has been tried on real hardware, and `caveat` says so to the reader.

export type Os = 'android' | 'ios' | 'windows' | 'macos' | 'linux'
export type Language = 'en' | 'de'

export interface Guide {
  printerId: string
  os: Os
  language: Language
  title: string
  /** `false`: this system cannot drive the printer; the steps go through a phone instead. */
  supported: boolean
  steps: string[]
  caveat: string
}

/** [English, German] */
type Text = [string, string]

interface PrinterGuide {
  name: string
  paper: Text
  /** Phones, then desktops; a missing desktop route means the printer only talks to phones. */
  android: Text[]
  ios: Text[]
  windows?: Text[]
  macos?: Text[]
  linux?: Text[]
  /** Switching off "improvements" on the printer or in the app. */
  enhancement: Text
  /** Who converts the colours, so that it happens exactly once. */
  colour: Text | ((os: Os) => Text)
}

const PHONE_ONLY: Text = [
  'No way to print from a computer is documented for this printer; it works with phones (Bluetooth, Xiaomi Home app). Export the picture as JPEG, send it to your phone and follow the Android or iPhone guide there.',
  'Für diesen Drucker ist kein Weg vom Computer dokumentiert, er arbeitet mit Handys (Bluetooth, App Xiaomi Home). Exportiere das Bild als JPEG, schicke es aufs Handy und folge dort der Anleitung für Android oder iPhone.',
]

const XIAOMI_COLOUR: Text = [
  'Export as sRGB JPEG. Xiaomi offers no paper profile and no colour settings, so do not use a wider colour space; the printer converts the colours itself.',
  'Als sRGB-JPEG exportieren. Xiaomi bietet weder Papierprofil noch Farbeinstellungen, also keinen größeren Farbraum verwenden; die Farben wandelt der Drucker selbst um.',
]

const SHARE_TO_XIAOMI_HOME: Text[] = [
  ['Turn on Bluetooth, open Xiaomi Home and add the printer with "+".', 'Bluetooth einschalten, Xiaomi Home öffnen und den Drucker über "+" hinzufügen.'],
  ['Save the picture to the gallery, then Share > Xiaomi Home (or pick it inside the printer page) and print.', 'Bild in der Galerie speichern, dann Teilen > Xiaomi Home (oder auf der Druckerseite auswählen) und drucken.'],
]

/** The apps of the 50 × 76 mm models resample on their own and ask for more pixels than the print head has. */
const POCKET_SIZE: Text = [
  'If you can choose the size when exporting, use about 1232 × 1874 pixels, twice the printer\'s own raster: the app resamples anyway, and Xiaomi asks for large pictures.',
  'Wenn du die Größe beim Export wählen kannst, nimm etwa 1232 × 1874 Pixel, das Doppelte des Druckerrasters: Die App rechnet das Bild ohnehin um, und Xiaomi verlangt große Bilder.',
]

/** Both ZINK pocket printers: same paper and app, different names for the settings. */
function zink(name: string, enhancement: Text): PrinterGuide {
  return {
    name,
    paper: [
      'Load 50 × 76 mm (2 × 3 in) ZINK sticker paper together with the orange calibration card from the same pack.',
      'ZINK-Klebepapier 50 × 76 mm (2 × 3 Zoll) zusammen mit der orangen Kalibrierkarte aus derselben Packung einlegen.',
    ],
    android: [...SHARE_TO_XIAOMI_HOME, POCKET_SIZE],
    ios: [...SHARE_TO_XIAOMI_HOME, POCKET_SIZE],
    enhancement,
    colour: [
      'Export as sRGB JPEG; there are no colour settings. ZINK has no black ink: expect paler colours and lighter shadows than on screen.',
      'Als sRGB-JPEG exportieren; Farbeinstellungen gibt es nicht. ZINK hat kein Schwarz: Farben werden blasser und Schatten heller als am Bildschirm.',
    ],
  }
}

const PRINTERS: Record<string, PrinterGuide> = {
  'canon-selphy-cp1500': {
    name: 'Canon SELPHY CP1500',
    paper: [
      'Load a Canon paper and ink kit and use the matching cassette: postcard 100 × 148 mm (KP or RP kits), L 89 × 119 mm (KL) or card 54 × 86 mm (KC). Borderless printing cuts a few millimetres off every edge.',
      'Canon-Papier-Farbband-Set einlegen und die passende Kassette verwenden: Postkarte 100 × 148 mm (KP- oder RP-Sets), L 89 × 119 mm (KL) oder Karte 54 × 86 mm (KC). Randloser Druck schneidet an jeder Kante einige Millimeter ab.',
    ],
    android: [
      ['On the printer: Wi-Fi settings > Connection Settings, connect directly or through your router. Wi-Fi settings > Display Wi-Fi status shows the QR code for the Canon app.', 'Am Drucker: WLAN-Einstellungen > Verbindungseinst., direkt oder über den Router verbinden. WLAN-Einstellungen > WLAN-Status anzeigen zeigt den QR-Code für die Canon-App.'],
      ['Open the Canon SELPHY Photo Layout app, scan the QR code on the printer and choose the "Photos" layout (leaves the picture unchanged). Or enable the Mopria Print Service: Print > Canon SELPHY CP1500, pick the loaded paper size and switch Borderless on.', 'Die App Canon SELPHY Photo Layout öffnen, den QR-Code am Drucker scannen und das Layout "Fotos" wählen (lässt das Bild unverändert). Oder den Mopria Print Service aktivieren: Drucken > Canon SELPHY CP1500, eingelegte Papiergröße wählen und Randlos einschalten.'],
    ],
    ios: [
      ['Connect the iPhone and the printer to the same Wi-Fi (or directly to the printer).', 'iPhone und Drucker ins selbe WLAN bringen (oder direkt mit dem Drucker verbinden).'],
      ['Share > Print, choose Canon SELPHY CP1500 (AirPrint). The paper size follows the cassette. The SELPHY Photo Layout app works too.', 'Teilen > Drucken, Canon SELPHY CP1500 wählen (AirPrint). Die Papiergröße richtet sich nach der Kassette. Auch die App SELPHY Photo Layout funktioniert.'],
    ],
    windows: [
      ['Connect by Wi-Fi (same router) or USB-C: Settings > Bluetooth & devices > Printers & scanners > Add device > Canon SELPHY CP1500.', 'Per WLAN (selber Router) oder USB-C verbinden: Einstellungen > Bluetooth und Geräte > Drucker und Scanner > Gerät hinzufügen > Canon SELPHY CP1500.'],
      ['If Windows offers only Letter or A4 in greyscale: users report that updating the printer\'s firmware (1.0.7.0 or later, from Canon\'s support pages) and then removing and adding the printer again in Windows helps.', 'Bietet Windows nur Letter oder A4 in Graustufen an: Laut Nutzerberichten hilft es, die Firmware des Druckers zu aktualisieren (1.0.7.0 oder neuer, von Canons Support-Seiten) und den Drucker dann in Windows zu entfernen und neu hinzuzufügen.'],
      ['In the print dialog choose the paper size of the loaded cassette, borderless, and "fill"; no colour adjustments in the application.', 'Im Druckdialog die Papiergröße der eingelegten Kassette, Randlos und "Ausfüllen" wählen; keine Farbkorrektur im Programm.'],
    ],
    macos: [
      ['Connect by Wi-Fi or USB-C: System Settings > Printers & Scanners > Add Printer > Canon SELPHY CP1500.', 'Per WLAN oder USB-C verbinden: Systemeinstellungen > Drucker & Scanner > Drucker hinzufügen > Canon SELPHY CP1500.'],
      ['In the print dialog choose Postcard (borderless), 89 × 119 mm or 54 × 86 mm, matching the cassette.', 'Im Druckdialog passend zur Kassette Postkarte (randlos), 89 × 119 mm oder 54 × 86 mm wählen.'],
    ],
    linux: [
      ['Wi-Fi: lpadmin -p selphy -E -v \'ipps://Canon%20SELPHY%20CP1500._ipps._tcp.local/\' -m everywhere. USB needs Gutenprint 5.3.5 or later (driverless USB fails on this model).', 'WLAN: lpadmin -p selphy -E -v \'ipps://Canon%20SELPHY%20CP1500._ipps._tcp.local/\' -m everywhere. USB braucht Gutenprint 5.3.5 oder neuer (treiberloses USB versagt bei diesem Modell).'],
      ['Choose PageSize Postcard.Borderless or the size of your cassette (needs a recent CUPS).', 'PageSize Postcard.Borderless oder die Größe deiner Kassette wählen (braucht ein aktuelles CUPS).'],
    ],
    enhancement: [
      'On the printer: Setup > Print settings: Image Optimize OFF (it is on by default), Brightness and Color Adjustment 0, Filter, Smooth Skin, Red-Eye, Date and File Number off. Then Setup > Printer Setup > Keep Print Settings ON. Canon documents these settings only for printing from a card or USB stick, so printing a JPEG from a USB-C stick should be the most repeatable way; try one first, Canon warns that pictures edited on a computer may not print.',
      'Am Drucker: Setup > Druckeinstell.: Bild optimieren AUS (ab Werk an), Helligkeit und Farbanpassung 0, Filter, Glatte Haut, Rote Augen korr, Datum und Dateinummer aus. Dann Setup > Drucker Setup > Einstell. beibeh. AN. Canon dokumentiert diese Einstellungen nur für den Druck von Karte oder USB-Stick; ein JPEG vom USB-C-Stick sollte sich daher am besten wiederholen lassen. Erst eines probieren: Laut Canon werden am Computer bearbeitete Bilder unter Umständen nicht gedruckt.',
    ],
    colour: [
      'Send an sRGB JPEG. The printer applies its own colour processing and no way to switch it off is documented. So convert at most once before: either not at all, or with a calibration or profile that was made by printing the same way.',
      'Ein sRGB-JPEG senden. Der Drucker wendet seine eigene Farbverarbeitung an, eine Abschaltung ist nicht dokumentiert. Vorher also höchstens einmal umrechnen: entweder gar nicht oder mit einer Kalibrierung bzw. einem Profil, das auf demselben Druckweg erstellt wurde.',
    ],
  },

  'epson-et-8550': {
    name: 'Epson EcoTank ET-8550',
    paper: [
      'Load photo paper (10 × 15 cm up to A3+ 329 × 483 mm) and set the same paper type on the printer and in the print dialog. A5 and A6 cannot print borderless; thick art board goes one sheet at a time into the back slot, with margins, and the bottom 20 mm of the sheet stay blank there.',
      'Fotopapier einlegen (10 × 15 cm bis A3+ 329 × 483 mm) und am Drucker wie im Druckdialog denselben Papiertyp einstellen. A5 und A6 gehen nicht randlos; dicker Karton kommt einzeln in den hinteren Einzug und wird mit Rand gedruckt, die unteren 20 mm des Blatts bleiben dabei frei.',
    ],
    android: [
      ['Android offers no way to use a paper profile or to switch off the printer\'s colour processing; for colour-critical prints use a computer.', 'Android bietet weder Papierprofile noch eine Abschaltung der Farbverarbeitung des Druckers; für farbverbindliche Drucke einen Computer verwenden.'],
      ['Enable Epson Print Enabler or the Mopria Print Service, open the picture in the gallery, choose Print and set the exact paper size, paper type and borderless.', 'Epson Print Enabler oder den Mopria Print Service aktivieren, das Bild in der Galerie öffnen, Drucken wählen und genaue Papiergröße, Papiertyp und Randlos einstellen.'],
    ],
    ios: [
      ['Install Epson Print Layout (iOS/iPadOS 15.5 or later) and select the ET-8550.', 'Epson Print Layout installieren (ab iOS/iPadOS 15.5) und den ET-8550 wählen.'],
      ['Choose paper size, paper type and the ICC profile of your paper there. Plain AirPrint offers no profile control.', 'Dort Papiergröße, Papiertyp und das ICC-Profil des Papiers wählen. Reines AirPrint bietet keine Profilsteuerung.'],
    ],
    windows: [
      ['Install the Epson driver.', 'Den Epson-Treiber installieren.'],
      ['In the print dialog set Document Size, tick Borderless if wanted, set Paper Type to your paper and Quality to High or Best.', 'Im Druckdialog das Dokumentformat einstellen, bei Bedarf Randlos anhaken, als Druckmedium dein Papier und als Qualität Hoch oder Beste wählen.'],
    ],
    macos: [
      ['Add the printer with the Epson driver, not the AirPrint driver.', 'Den Drucker mit dem Epson-Treiber hinzufügen, nicht mit dem AirPrint-Treiber.'],
      ['In the print dialog choose the paper size named Borderless (if wanted), the matching Media Type and Best quality.', 'Im Druckdialog die Papiergröße mit dem Zusatz Randlos (falls gewünscht), den passenden Medientyp und die beste Qualität wählen.'],
    ],
    linux: [
      ['Install the Epson driver epson-inkjet-printer-escpr2.', 'Den Epson-Treiber epson-inkjet-printer-escpr2 installieren.'],
      ['Print a PNG that has 360 dpi stored in it, for example (not tried): lp -d QUEUE -o PageSize=T4X6FULL -o MediaType=PMPHOTO_HIGH -o Ink=COLOR -o print-scaling=none file.png', 'Ein PNG drucken, in dem 360 dpi gespeichert sind, zum Beispiel (nicht erprobt): lp -d WARTESCHLANGE -o PageSize=T4X6FULL -o MediaType=PMPHOTO_HIGH -o Ink=COLOR -o print-scaling=none datei.png'],
    ],
    enhancement: [
      'Turn off Fix Photo and every automatic correction, EPSON Vivid, red-eye removal, edge smoothing and thin-line emphasis, and print at 100 % scale. Keep High Speed the way the maker of your paper profile states it.',
      'Fix Photo und jede Automatikkorrektur, EPSON Vivid, Rote-Augen-Korrektur, Kantenglättung und die Hervorhebung dünner Linien ausschalten und mit 100 % Größe drucken. "High Speed" so einstellen, wie es der Anbieter des Papierprofils vorgibt.',
    ],
    colour: (os) => {
      if (os === 'windows' || os === 'macos') {
        const off: Text = os === 'windows'
          ? ['More Options > Color Correction: Custom > Advanced > No Color Adjustment', 'Weitere Optionen > Farbkorrektur: Benutzerdefiniert > Erweitert > Keine Farbanpassung']
          : ['Color Matching > EPSON Color Controls, then Color Options > Off (No Color Adjustment)', 'Farbanpassung > EPSON Color Controls, dann Farboptionen > Aus (keine Farbkorrektur)']
        return [
          `Convert colours only once. Either send sRGB and leave the driver's colour correction on its default, or let a colour-managed program convert to the ICC profile of your paper and set ${off[0]}. Never both. Photo apps and PDF viewers may convert an embedded profile again.`,
          `Farben nur einmal umrechnen. Entweder sRGB senden und die Farbkorrektur des Treibers auf Standard lassen, oder ein farbverwaltetes Programm ins ICC-Profil des Papiers umrechnen lassen und ${off[1]} einstellen. Nie beides. Foto-Apps und PDF-Betrachter rechnen ein eingebettetes Profil unter Umständen noch einmal um.`,
        ]
      }
      if (os === 'ios') {
        return ['Let Epson Print Layout apply the paper profile to an sRGB picture; do not convert the picture to the profile before.', 'Epson Print Layout das Papierprofil auf ein sRGB-Bild anwenden lassen; das Bild nicht schon vorher ins Profil umrechnen.']
      }
      return os === 'linux'
        ? ['Send sRGB. This driver cannot switch its colour processing off, so a ready-made paper profile does not fit; only a profile measured from a chart printed the same way does.', 'sRGB senden. Dieser Treiber kann seine Farbverarbeitung nicht abschalten, fertige Papierprofile passen daher nicht; nur ein Profil aus einem genauso gedruckten Testchart.']
        : ['Send an sRGB picture and leave the colours to the printer.', 'Ein sRGB-Bild senden und die Farben dem Drucker überlassen.']
    },
  },

  'xiaomi-instant-photo-printer-1s': {
    name: 'Xiaomi Instant Photo Printer 1S',
    paper: [
      'Load 100 × 148 mm (6 inch) paper with its ribbon, or the 86 × 102 mm adhesive paper for square 3 inch prints.',
      'Papier 100 × 148 mm (6 Zoll) mit Farbband einlegen oder das Klebepapier 86 × 102 mm für quadratische 3-Zoll-Drucke.',
    ],
    android: [
      ['Set up the printer\'s Wi-Fi once with Xiaomi Home (2.4 GHz only). Without a router, hold the direct-connection button for 3 s and join the printer\'s hotspot (password on the bottom label).', 'Das WLAN des Druckers einmal mit Xiaomi Home einrichten (nur 2,4 GHz). Ohne Router die Direktverbindungstaste 3 s halten und den Hotspot des Druckers wählen (Passwort auf dem Etikett am Boden).'],
      ['Gallery > Print (Mopria Print Service), or print in Xiaomi Home. 3 inch paper works only in the app.', 'Galerie > Drucken (Mopria Print Service) oder in Xiaomi Home drucken. 3-Zoll-Papier geht nur in der App.'],
    ],
    ios: [
      ['Be on the same Wi-Fi as the printer, or join its hotspot (hold the direct-connection button for 3 s).', 'Ins selbe WLAN wie der Drucker oder in seinen Hotspot (Direktverbindungstaste 3 s halten).'],
      ['Share > Print (AirPrint) and choose "Xiaomi Instant Photo Printer 1S [XXXX]", or use Xiaomi Home (recommended for 3 inch paper). Xiaomi Home is needed once to set up the printer\'s Wi-Fi.', 'Teilen > Drucken (AirPrint) und "Xiaomi Instant Photo Printer 1S [XXXX]" wählen oder Xiaomi Home verwenden (empfohlen für 3-Zoll-Papier). Für die WLAN-Einrichtung des Druckers braucht man Xiaomi Home einmal.'],
    ],
    windows: [
      ['Set up Wi-Fi with the phone app first, install the driver (https://i01.appmifile.com/webfile/globalweb/drivers/Xiaomi_Photo_Printer_1S.zip) and add the printer.', 'Zuerst das WLAN mit der Handy-App einrichten, den Treiber installieren (https://i01.appmifile.com/webfile/globalweb/drivers/Xiaomi_Photo_Printer_1S.zip) und den Drucker hinzufügen.'],
      ['Choose paper 4 × 6 inch (3 × 3 inch for the square paper) and print at actual size (100 %), not "fill": the driver\'s 4 × 6 page is larger than the paper, and filling it would enlarge the picture by about 3 %.', 'Papier 4 × 6 Zoll wählen (3 × 3 Zoll beim quadratischen Papier) und in Originalgröße (100 %) drucken, nicht "Ausfüllen": Die 4 × 6-Seite des Treibers ist größer als das Papier, Ausfüllen würde das Bild um etwa 3 % vergrößern.'],
    ],
    macos: [
      ['Be on the same network or the printer\'s hotspot; the printer appears as AirPrint printer (not verified).', 'Ins selbe Netz oder in den Hotspot des Druckers; er erscheint als AirPrint-Drucker (nicht geprüft).'],
      ['Choose paper 100 × 148 mm (4 × 6), borderless.', 'Papier 100 × 148 mm (4 × 6), randlos wählen.'],
    ],
    linux: [
      ['Driverless CUPS over IPP should find it: lpstat -e (not verified).', 'CUPS sollte ihn treiberlos über IPP finden: lpstat -e (nicht geprüft).'],
      ['Look up the media names with lpoptions -p NAME -l, then: lp -d NAME -o media=MEDIA -o print-scaling=fill image.jpg', 'Die Papiernamen mit lpoptions -p NAME -l nachsehen, dann: lp -d NAME -o media=PAPIER -o print-scaling=fill bild.jpg'],
    ],
    enhancement: [
      'No filter in Xiaomi Home and no cropping or rotating you did not intend. In system print dialogs switch off auto-enhance.',
      'In Xiaomi Home keinen Filter und kein ungewolltes Zuschneiden oder Drehen. In Druckdialogen des Systems die automatische Verbesserung ausschalten.',
    ],
    colour: XIAOMI_COLOUR,
  },

  'xiaomi-mijia-photo-printer': {
    name: 'Xiaomi Mijia Photo Printer (6 inch)',
    paper: ['Load 100 × 148 mm (6 inch) paper with its ribbon.', 'Papier 100 × 148 mm (6 Zoll) mit Farbband einlegen.'],
    android: [
      ['Join the same 2.4 GHz Wi-Fi as the printer. In Mi Home the China model may only appear with the app region set to Mainland China.', 'Ins selbe 2,4-GHz-WLAN wie der Drucker gehen. In Mi Home erscheint das China-Modell unter Umständen nur mit der App-Region Festlandchina.'],
      ['Print from Mi Home, or from the gallery with Print if a Mopria print service finds the printer.', 'Aus Mi Home drucken oder aus der Galerie über Drucken, falls ein Mopria-Druckdienst den Drucker findet.'],
    ],
    ios: [
      ['Join the same 2.4 GHz Wi-Fi as the printer.', 'Ins selbe 2,4-GHz-WLAN wie der Drucker gehen.'],
      ['Share > Print (AirPrint), or use Mi Home.', 'Teilen > Drucken (AirPrint) oder Mi Home verwenden.'],
    ],
    windows: [
      ['Same 2.4 GHz network: Settings > Bluetooth & devices > Printers > Add (not verified).', 'Selbes 2,4-GHz-Netz: Einstellungen > Bluetooth und Geräte > Drucker > Hinzufügen (nicht geprüft).'],
      ['Choose paper 100 × 148 mm, borderless.', 'Papier 100 × 148 mm, randlos wählen.'],
    ],
    macos: [
      ['Same network; the printer should appear as AirPrint printer (not verified).', 'Selbes Netz; der Drucker sollte als AirPrint-Drucker erscheinen (nicht geprüft).'],
      ['Choose paper 100 × 148 mm, borderless.', 'Papier 100 × 148 mm, randlos wählen.'],
    ],
    linux: [
      ['Same network; try driverless CUPS (IPP, AirPrint) (not verified).', 'Selbes Netz; treiberloses CUPS (IPP, AirPrint) probieren (nicht geprüft).'],
      ['Choose paper 100 × 148 mm, borderless.', 'Papier 100 × 148 mm, randlos wählen.'],
    ],
    enhancement: [
      'No filter in Mi Home. In system print dialogs switch off auto-enhance if offered and check the crop preview.',
      'In Mi Home keinen Filter verwenden. In Druckdialogen des Systems die automatische Verbesserung ausschalten, falls vorhanden, und die Zuschnittvorschau prüfen.',
    ],
    colour: XIAOMI_COLOUR,
  },

  'xiaomi-mijia-instant-photo-printer-2': {
    name: 'Mijia Instant Photo Printer 2',
    paper: [
      'Load 100 × 180 mm paper (the picture is 100 × 148 mm, the ends tear off; as a duo two 74 × 100 mm prints) or square 86 × 102 mm stickers, with the matching ribbon.',
      'Papier 100 × 180 mm (Bild 100 × 148 mm, die Enden werden abgerissen; als Duo zwei Drucke 74 × 100 mm) oder quadratische Sticker 86 × 102 mm mit passendem Farbband einlegen.',
    ],
    android: [
      ['Android 7.0 or later with Xiaomi Home 10.9 or later; connect the printer over Bluetooth.', 'Ab Android 7.0 mit Xiaomi Home ab 10.9; den Drucker über Bluetooth verbinden.'],
      ['Save the picture to the gallery, then share it to Xiaomi Home or pick it inside the printer page.', 'Bild in der Galerie speichern, dann an Xiaomi Home teilen oder auf der Druckerseite auswählen.'],
    ],
    ios: [
      ['iOS 11 or later with Xiaomi Home 10.9 or later; connect over Bluetooth (no AirPrint).', 'Ab iOS 11 mit Xiaomi Home ab 10.9; über Bluetooth verbinden (kein AirPrint).'],
      ['Save the picture to Photos, then share it to Xiaomi Home or pick it inside the printer page.', 'Bild in Fotos speichern, dann an Xiaomi Home teilen oder auf der Druckerseite auswählen.'],
    ],
    enhancement: [
      'In Xiaomi Home: no LUT filter, template, frame, watermark or hidden-message texture; choose the plain glossy laminate.',
      'In Xiaomi Home: kein LUT-Filter, keine Vorlage, kein Rahmen, Wasserzeichen oder Geheimbotschafts-Muster; das glatte glänzende Laminat wählen.',
    ],
    colour: XIAOMI_COLOUR,
  },

  'xiaomi-portable-photo-printer': zink('Mi Portable Photo Printer', [
    'In Xiaomi Home choose no filter, template, frame or AR/audio extra. A 2:3 picture leaves the app nothing to crop.',
    'In Xiaomi Home keinen Filter, keine Vorlage, keinen Rahmen und keine AR-/Audio-Extras wählen. Bei einem 2:3-Bild muss die App nichts zuschneiden.',
  ]),

  'xiaomi-portable-photo-printer-1s': zink('Xiaomi Portable Photo Printer 1S', [
    'In Xiaomi Home: Adjust > "no border" (or "no crop" to keep the whole picture), Filters none, Watermark none, and under Enhance leave every slider at zero.',
    'In Xiaomi Home: Anpassen > "kein Rand" (oder "nicht zuschneiden", um das ganze Bild zu behalten), Filter keine, Wasserzeichen keines, und unter Verbessern alle Regler auf null lassen.',
  ]),

  'xiaomi-portable-photo-printer-pro': {
    name: 'Xiaomi Portable Photo Printer Pro',
    paper: [
      'Load 50 × 76 mm (2 × 3 in) photo or sticker paper together with its ribbon.',
      'Fotopapier oder Sticker 50 × 76 mm (2 × 3 Zoll) zusammen mit dem Farbband einlegen.',
    ],
    android: [['Needs Android 8.0 or later and Xiaomi Home 10.5 or later.', 'Braucht Android 8.0 oder neuer und Xiaomi Home ab 10.5.'], ...SHARE_TO_XIAOMI_HOME, POCKET_SIZE],
    ios: [['Needs iOS 13 or later.', 'Braucht iOS 13 oder neuer.'], ...SHARE_TO_XIAOMI_HOME, POCKET_SIZE],
    enhancement: [
      'In Xiaomi Home: no filter, border or template, and remove the watermark (it is on by default).',
      'In Xiaomi Home: kein Filter, Rand oder Vorlage, und das Wasserzeichen entfernen (es ist ab Werk an).',
    ],
    colour: XIAOMI_COLOUR,
  },
}

const BROWSER_DIALOG: Text = [
  'Printing straight from the browser: check that the dialog shows your paper size, margins "none", scale 100 % and no headers or footers. A downloaded file in a photo program is more predictable.',
  'Beim Drucken direkt aus dem Browser prüfen, dass der Dialog deine Papiergröße, Ränder "keine", Skalierung 100 % und keine Kopf- oder Fußzeilen zeigt. Verlässlicher ist die heruntergeladene Datei in einem Fotoprogramm.',
]

const CAVEAT: Text = [
  'Compiled from manuals and specifications, not yet tried on a real printer. Menu names can differ with language and version. Print one test picture first.',
  'Aus Handbüchern und Datenblättern zusammengestellt, noch an keinem echten Drucker erprobt. Menünamen können je nach Sprache und Version abweichen. Zuerst ein Testbild drucken.',
]

const OS_NAMES: Record<Os, string> = { android: 'Android', ios: 'iPhone / iPad', windows: 'Windows', macos: 'macOS', linux: 'Linux' }

/** Ids of the printers that have guides; the same as in data/printers. */
export const GUIDE_PRINTER_IDS: string[] = Object.keys(PRINTERS)

/** The instructions for one printer and system, or `undefined` for a printer without a guide. */
export function printGuide(printerId: string, os: Os, language: Language = 'en'): Guide | undefined {
  if (!Object.hasOwn(PRINTERS, printerId)) return undefined
  const printer = PRINTERS[printerId]!
  const own = printer[os]
  const colour = typeof printer.colour === 'function' ? printer.colour(os) : printer.colour
  const desktop = os === 'windows' || os === 'macos' || os === 'linux'
  // Without a desktop route the phone does the work.
  const route = own ?? [PHONE_ONLY]
  const steps: Text[] = [printer.paper, ...route, printer.enhancement, colour, ...(desktop && own ? [BROWSER_DIALOG] : [])]
  const pick = (text: Text) => text[language === 'de' ? 1 : 0]
  return {
    printerId,
    os,
    language,
    title: `${printer.name}: ${OS_NAMES[os]}`,
    supported: own !== undefined,
    steps: steps.map(pick),
    caveat: pick(CAVEAT),
  }
}
