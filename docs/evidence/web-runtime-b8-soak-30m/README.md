# Current Web b8 — completed thirty-minute owned runtime soak

13 ธันวาคม 2026 (Asia/Bangkok)

**PASS2014 assertions, actual1,800,711.381ms** จาก shell `b8d8d5df3e8be268ac7de208` เวลาเริ่ม03:16:20.643น. และสิ้นสุด03:46:21.763น. ของเกมตัวอย่าง Orbit Catch ที่ Wut เป็นเจ้าของ บน desktop headless Chromium151.0.7922.34

ตรวจpopulation1/2/4/8,100dedicatedUI tab switches,2/4panesและsame native Worker objects ตามharnessเดิม มี30checkpointsและดาวน์โหลดactualWASM saves240ไฟล์ ทุกรายการมีhashตรงกับrawreportและsimulationtimeเพิ่มทุกcheckpoint ไม่มีpage/consoleerrors, off-originrequests หรือunexpectedWorkerclosures Originalexecจบexit0จริง ไม่ใช่เพียงการรอเวลาครบ

Rootอ่านrawreportและ240savefilesโดยตรง ตรวจmanifest295filesและZIP296entriesแบบbyte-exact/CRC/safe paths แล้วเทียบไฟล์distribution38รายการกับZIPที่ดาวน์โหลดจากpublicReleaseจริงและfrozendistหลังทดสอบ ทุกไฟล์ตรงกัน ดู [ROOT_REVIEW.json](ROOT_REVIEW.json), [รายงานไทย](REPORT_TH.md) และ [raw report](evidence/report.json)

ชุดเต็ม [wut-browser-web-b8-30min-soak-evidence.zip](wut-browser-web-b8-30min-soak-evidence.zip),717,605bytes,SHA256 `bff98eb757e8c985c19d99047aea92e67db9070cb1e8d668fa752351a156f3af` เก็บrawsavefiles,events,4screenshots,protocol,reproducibleharness/verification และsourcebindingครบ **MANIFEST.jsonระบุfull archive ไม่ใช่เฉพาะcompactsubsetในfolderนี้** ส่วนcompact-manifest.jsonระบุไฟล์ที่เก็บในGitfolderนี้

ต้นฉบับharness173บรรทัด SHA256 `4defc610d13f6a780d5b0dac46b1bb8d22c5952519c7491400dafe18f5590998` เปลี่ยนจากhistorical2981เพียงsnapshot targetตามprovenance patch ไม่มีการแก้harnessระหว่างรัน ผลนี้เป็นb8จริง ไม่ใช่ผล2981เดิมและไม่ใช่60/120นาที

Foregroundถูกอ่านจากnative document.hidden ตอนเริ่มและทุกcheckpoint ไม่ได้เก็บทุกvisibilitychangeตลอดช่วงแบบharnessCI120minใหม่ มีshortLibraryQA16.420sและnativevisibilityprobe0.537sทำงานร่วมในช่วงที่ระบุไว้ในprovenance/concurrent-qa.ndjson จึงไม่ใช่dedicatedperformancebenchmark ไม่มีRAM/FPS/physicalGPU/OSbackgroundหรือphysicalSafari/iOS/gameaccountqualification
