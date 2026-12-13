# Compatibility Matrix · Android / Cloud 0.1.6 และ Web 0.3.1

ตรวจเมื่อ 13 ธันวาคม 2026 ดู [คู่มือ 0.1.6](UNIVERSAL.md) สำหรับวิธีติดตั้ง อัปเดต AWS และย้อนรุ่น สถานะด้านล่างจำกัดเฉพาะความสามารถที่ระบุ แม้จะติดตั้งตัวเชื่อมได้ ยังต้องตรวจว่าผู้ให้บริการอนุญาตหรือมี API ที่ตรงกัน

| ระบบหรือเส้นทาง | สถานะ | สิ่งที่ตรวจแล้วและขอบเขต |
| --- | --- | --- |
| Linux x86-64, Node 24, Chromium บนเครื่องทดสอบ | รองรับและทดสอบจริง | เปิด Orbit Catch ในโปรเซสแยก รับ JPEG/WebP และวิดีโอ WebRTC ด้วย TURN บน loopback ทดสอบแตะ ส่งคำสั่ง และเชื่อมต่อกลับ ใช้โหมดทดสอบเฉพาะ fixture ภายในเครื่อง การใช้งานจริงบังคับเปิด browser sandbox |
| Web บน Chromium และ WebKit ของ Playwright | รองรับและทดสอบจริง | ทดสอบหน้าสัมผัส เปิด PWA จากแคชหลังหยุด origin เปลี่ยนขนาดและแนวจอ พิมพ์ไทย/อังกฤษ ตัวเลข Password, Textarea, Contenteditable, Shift ซ้ำ กดลบค้าง วางหลังรอสิทธิ์ สลับจอและส่ง IME composition ครั้งเดียว การแจ้งสิทธิ์และ IME ในชุดนี้ใช้เหตุการณ์จำลอง ตัวเล่นทั้งสอง engine แสดง Orbit Catch แบบ Snapshot 640×360 ยืนยันคำสั่งลูกศรและคงขนาด Canvas |
| Cloud Play บน Chromium | รองรับและทดสอบจริง | สองจอแชทแยก localStorage เขียน Clipboard จากหน้าอีก origin และอีก browser context วางหลายบรรทัดเป็นคำสั่งเดียว ทำคำตอบแรกหาย ยังได้รับเฉพาะข้อความที่สั่งและไม่ซ้ำ ทดสอบ WebCrypto, IndexedDB และการเพิกถอน |
| Android 11 Emulator x86-64 / WebView 83 | รองรับบางความสามารถ | สร้างและติดตั้ง APK debug กับ APK ทดสอบบน AOSP แบบ software emulation แล้ว CloudPlayerDeviceTest ผ่าน 1 รายการใน 69.4 วินาที ตรวจเหตุการณ์แตะจำลอง, inputmode, การไม่ให้ InputConnection ในแท็บปกติ, การแทรกข้อความไทยและการป้องกันคัดลอกช่องรหัสผ่านในตัวเล่น รวมการหมุนจอโดยไม่โหลดใหม่ ยังไม่ยืนยัน IME จริง |
| Android จริง, Android Chrome, Safari บน iPhone/iPad, PWA ติดตั้งบนอุปกรณ์ | ยังไม่ได้ทดสอบ | ต้องตรวจคีย์บอร์ดระบบจริง การอนุญาตจาก Clipboard ภายนอก การกลับจาก IME และความแตกต่างของ WebView ตามผู้ผลิต WebKit บน Linux ไม่ยืนยันพฤติกรรม Safari บนเครื่องจริง |
| Android Cloud Phone, VM, Redroid, Waydroid, Anbox Cloud, Genymotion, Redfinger, LDCloud, VMOS Cloud | รองรับผ่าน Generic Adapter | แชร์แท็บ Wut ใน foreground เมื่อระบบอนุญาตให้ติดตั้ง APK หรือเชื่อม API `android` ที่ผู้ดูแลจัดเตรียม ไม่ยืนยันเครื่องเช่าและการเปิดแอปอื่น |
| Windows 10/11, Server, เครื่องส่วนตัว | รองรับบางความสามารถ | มี Agent บน Node, browser adapter และซอร์สตัวติดตั้ง Inno Setup แบบ user session ยังไม่ได้ compile EXE หรือทดสอบบน Windows |
| Windows 365, Azure Virtual Desktop, Dev Box, WorkSpaces, AppStream, Citrix, Shadow PC | รองรับผ่าน Generic Adapter | ต้องอนุญาตให้ติดตั้ง Agent หรือมีตัวกลางที่รองรับสัญญา API ของ Wut ทดสอบเฉพาะการอนุมัติ provider จำลอง ไม่มีการรับรอง RDP หรือการควบคุม desktop จริง |
| Ubuntu/Debian, Amazon Linux, Fedora, Rocky, AlmaLinux, Alpine, ARM64, Docker, Kubernetes | รองรับผ่าน Generic Adapter | ใช้ Linux installer หรือ container เมื่อมี Node และ browser sandbox ที่เข้ากันได้ ตรวจ libc และสิทธิ์แต่ละ image เอง ทดสอบการติดตั้งแพ็กเกจ Linux ในโฟลเดอร์ชั่วคราวบน x86-64 ยังไม่ได้เริ่มบริการ systemd จริง |
| macOS Intel / Apple Silicon, ChromeOS, FreeBSD, NAS, Home Server, Bare Metal, Dedicated, VMware, Hyper-V, VirtualBox, Proxmox, KVM/QEMU | ยังไม่ได้ทดสอบ | ใช้ Agent ใน guest ที่รองรับหรือเชื่อมผ่าน API ที่อนุมัติ เคารพ Screen Recording และ Accessibility บน macOS ไม่มีการให้สิทธิ์ข้ามระบบ |
| Desktop Application, Full Desktop, Firefox host, X11/Wayland, RDP/VNC/SPICE/SSH, WSS สำหรับส่งภาพ | อยู่ระหว่างพัฒนา | มีสัญญา provider ฝั่ง HTTPS สำหรับ application และ desktop เท่านั้น การจับหน้าต่างแบบ native และโปรโตคอลเหล่านี้ยังไม่มีตัวเชื่อมตรง ตรวจพบ Firefox ไม่ได้แปลว่าใช้เปิดเกมได้ |
| iOS / iPadOS เป็นโฮสต์ควบคุมแอปใดก็ได้ และการจับเนื้อหาที่ OS ป้องกัน | ไม่รองรับเนื่องจากข้อจำกัดของแพลตฟอร์ม | ใช้เว็บรับภาพในขอบเขตที่ระบบอนุญาตเท่านั้น ไม่มีการข้ามการขอสิทธิ์ |
| AWS EC2 Thailand เครื่องเดิมและ Wolvesville | ยังไม่ได้ทดสอบ | ไม่ได้เข้าถึงเครื่องจริง ข้อมูลตั้งต้นคือ Orbit Catch เชื่อมต่อผิดพลาดและ Wolvesville ตอบ HTTP 403 ผลจากเกมตัวอย่างบน loopback ไม่ยืนยันว่าเว็บไซต์จะผ่าน |

### วิธีตรวจซ้ำและช่องว่างก่อนเผยแพร่

- **Gateway** ทดสอบ HTTP ในเครื่องกับ Agent จำลองสองเครื่อง แยกสิทธิ์ผู้เล่น ใส่เครื่องใหม่หลังเริ่มระบบโดยไม่เปลี่ยน APK แยกภาพและคำสั่งตาม session ID ทดสอบ IP จำลองเปลี่ยนโดยยังใช้ Machine ID เดิม และปฏิเสธผลจาก Agent ผิดตัว ยังไม่ได้ทดสอบ NAT หรือย้าย IP บน WAN จริง
- **Agent** ตรวจแหล่งติดตั้งที่กำหนดไว้ CPU, RAM, GPU เมื่อมีเครื่องมือ, พื้นที่ว่าง, สิทธิ์ใช้ KVM และชนิด display บางส่วน ไม่มีการทดสอบ nested virtualization หรือสิทธิ์ติดตั้งจริงทุกระบบ ยังไม่มี MSI, DEB, RPM, DMG, PKG หรือ image สำเร็จรูปใหม่สำหรับ AWS/Azure/GCP/Android ไม่ได้เตรียมเครื่องที่มีค่าใช้จ่ายหรือ deploy ด้วยปุ่มเดียว
- **ความจุและค่าใช้จ่าย** ใช้ข้อมูลเครื่องและข้อจำกัดของผู้ดูแล รักษาการจองและการ drain ใน Pool เดิม ปริมาณเครดิต ราคา และปุ่มเตรียมเครื่องยังขึ้นกับข้อมูลของแต่ละ adapter สถานะ Agent แยก discovered, ready, running, offline และ unsupported ส่วนสถานะเตรียมเครื่องหรือสิทธิ์ provider ขึ้นกับ Controller ไม่รับรองจำนวนจอคงที่
- **เครือข่ายทดสอบ** Chrome for Testing 151 และ TURN loopback ผ่านการรับภาพใน Chromium การทดลองก่อนหน้าด้วย Chromium 156 ที่มากับระบบมีปัญหาการเชื่อมต่อ WebRTC จึงยังต้องตรวจความเข้ากันได้กับ Chrome Stable ที่ใช้งานจริง
- **คำสั่งทดสอบ** รัน `cd web && npm run build && npm run test:keyboard` หลังติดตั้ง dependencies และ Playwright ทั้งสอง engine ตรวจ Snapshot บน WebKit ด้วย `node tests/cloud-play.mjs webkit --snapshot` ใช้ `node tests/cloud-play.mjs chromium --stream` เมื่อมีเส้นทาง WebRTC ในเครื่อง ตั้ง `WUT_CHROMIUM` เป็น executable ที่ใช้ทดสอบ จาก `cloud/` ใช้ `node --test test/{agent,devices,keyboard,game-access,multicloud-runtime,multicloud-reconnect,multicloud-ui,server}.test.mjs` คำสั่งในคู่มือนี้ใช้ Bash
- **กฎเว็บไซต์** fixture จำลองตรวจ HTTPS, รายการ CDN, WSS, การปฏิเสธ redirect, การบล็อกปลายทาง metadata และการหยุดหลัง HTTP 403 ไม่ได้เชื่อมต่อเกมภายนอก
- **Android** รัน `./gradlew :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug` ตรวจการบรรจุไฟล์ด้วย `scripts/verify-network-fixture-packaging.py` และใช้ `adb shell am instrument -w -e class dev.wut.browser.CloudPlayerDeviceTest dev.wut.browser.test/androidx.test.runner.AndroidJUnitRunner` กับอุปกรณ์ทดสอบที่ติดตั้งทั้งสอง APK แล้ว หากใช้ software emulator ที่ไม่มี KVM สามารถเพิ่ม `-e wutTimeoutScale 12` ก่อน `-e class` เพื่อรอ WebView นานขึ้น ในรอบนี้การรอ JavaScript 10 วินาทีไม่พอ และโปรแกรมสั่ง focus บน WebView ที่ไม่ได้รับโฟกัสไม่ได้จำลองการแตะ การทดสอบที่ผ่านใช้ตัวคูณ 12 ขอ focus ให้ WebView และส่ง pointerdown จำลองก่อนตรวจทั้งสี่เงื่อนไขแยกกัน ชุด APK ที่รันบน emulator สร้างก่อนย้ายรายชื่อผู้ให้บริการทั่วไปไปยังเซิร์ฟเวอร์ ส่วน APK ที่สร้างหลังย้ายตรวจ versionCode 7 และเทียบทรัพยากรทั้ง 12 ไฟล์กับซอร์สแล้ว
- **ตรวจด้วยคนบนอุปกรณ์จริง** ใช้ข้อมูลทดสอบเท่านั้น แตะ input, textarea, contenteditable และช่องแชทในเกม ตรวจว่า IME ไม่เปิดเอง พิมพ์คำที่มีสระกับวรรณยุกต์ ลบและแทรกกลางคำ ตรวจว่ารหัสผ่านไม่ให้คัดลอก เปิดแอปข้อความอื่น คัดลอกข้อความหลายบรรทัดแล้วลองอนุญาตและปฏิเสธการวาง สลับสองจอจากต่างโฮสต์ระหว่างรอคำตอบ จากนั้นเปิด IME ด้วยปุ่มใน Wut และปิดโดยใช้ Back ตรวจซ้ำแนวตั้ง แนวนอน และบนแท็บเล็ต ห้ามบันทึก PIN รหัสผ่าน หรือข้อมูล Clipboard ในหลักฐานทดสอบ

## หลักฐานเดิมของ Controller และบัญชีผู้ให้บริการ · 0.1.5


ตรวจซอร์สและ fixture เมื่อ 13 ธันวาคม 2026 ตัวเชื่อม Native ยังไม่ได้ทดสอบกับบัญชีหรือเครื่องเช่าจริงทุกค่าย ปุ่มที่เห็นขึ้นกับ capability, นโยบาย, สถานะที่อ่านได้ และสิทธิ์ที่ API อนุญาต เครื่องหมาย — หมายถึงไม่มีข้อมูลในรอบนี้

| ผู้ให้บริการ | ระดับ | รายการและสถานะ | เริ่ม / หยุด / รีสตาร์ต / ลบ / สร้าง | ราคาและโควตา |
| --- | --- | --- | --- | --- |
| [AWS EC2](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/) | Native · SDK v3 | STS owner, Region ที่กำหนด, instances, instance types, RAM, GPU/VRAM ตามรุ่น | ครบห้าคำสั่ง สร้างจาก launch template | ต้องป้อนอัตราและงบเอง ยังไม่อ่าน Cost Explorer หรือ Service Quotas |
| [Google Compute Engine](https://cloud.google.com/compute/docs/reference/rest/v1) | Native · REST v1 | Project, zones, instances, machine และ accelerator types | ครบห้าคำสั่ง restart ใช้ reset สร้างจาก global template | อ่าน regional quota ได้ ราคาและยอดจริงจากผู้ดูแล |
| [Runpod](https://docs.runpod.io/api-reference-v2/overview) | Native · REST v2 | Account, data centers, CPU/GPU Pods, stock, VRAM ตาม catalog, HTTPS proxy และ TCP mapping | ครบห้าคำสั่งตาม actions ของ Pod และ template | ราคา compute, spend rate, ประวัติยอด Pod แยก CPU/GPU/disk |
| [DigitalOcean](https://docs.digitalocean.com/reference/api/) | Native · อ่านอย่างเดียว | Account, Regions, Droplets และ sizes | — | ราคา size ต่อชั่วโมงและจำนวน Droplets ที่อนุญาต |

ทุกบริการข้างต้นยังใช้ URL และคีย์โดยตรงได้เมื่อติดตั้ง [Runtime](MULTICLOUD.md) หากไม่มีสิทธิ์เรียก provider API ให้ใช้แบบ Generic หรือ Manual

| กลุ่ม | ระดับและวิธีเริ่ม | ข้อจำกัด |
| --- | --- | --- |
| Azure VM, Oracle Cloud, Alibaba Cloud, Tencent Cloud, Huawei Cloud, IBM Cloud | Generic · Linux VM ผ่าน SSH หรือ Docker | ไม่มี API จัดการบัญชีจาก Controller |
| Vast.ai, Lambda Cloud, CoreWeave, Paperspace, TensorDock, CUDO Compute, Scaleway GPU | Generic · เครื่องถาวรหรือ container | ตรวจ user namespace, GPU driver, WebRTC และ NAT ต่อรุ่นก่อนใช้ |
| Vultr, Hetzner, Akamai/Linode, OVHcloud, Contabo, UpCloud, Kamatera, AWS Lightsail และ VPS หรือ Dedicated อื่น | Generic · Linux หรือ Compose | ตรวจทรัพยากรจริง ค่า network และเส้นทางสื่อเอง |
| Docker, Compose, Kubernetes, ECS, GKE, AKS และ Container Hosting | Generic · Dockerfile เดียวกัน | ต้องมี browser sandbox, ingress และ origin คงที่ต่อ Runtime การตั้งค่า cluster เป็นงานของผู้ดูแล |
| PC, Home Server, Linux, WSL2 บน Windows, NAS, Bare Metal, Private Cloud และผู้ให้บริการอื่น | Manual · URL HTTPS และคีย์ของ Wut Runtime | Windows native ยังไม่มีบริการแยก ARM64 และ WSL2 ยังไม่ผ่านการยืนยันบนอุปกรณ์จริง |
| Custom HTTPS และ Custom API | Manual เมื่อใช้โปรโตคอลเดิม หรือเขียน [Adapter](controller/README.md) เพิ่มบนเซิร์ฟเวอร์ | URL ทั่วไปที่ไม่มี Wut Runtime ไม่ใช่ปลายทางเล่นเกม |
| Static hosting, object storage, serverless ที่ไม่รักษาโปรเซส | ไม่รองรับเป็น Runtime | ใช้โฮสต์ Web Launcher ได้เมื่อรองรับไฟล์ของ Web Edition |

## ขอบเขตการตรวจ

- `cd cloud && npm run test:multicloud` ใช้ fixture สำหรับผู้ให้บริการทั้งสี่ ทดสอบสิทธิ์ การป้องกัน SSRF การกันงบ การจัดสรร การ drain การอัปเดต และ UI ด้วย Chromium บน loopback
- ตรวจ preflight บน Linux x86-64 และทดลองเฉพาะเส้นทางเปิดเกมจาก Pool ด้วย Chromium sandbox และ TURN/TCP ภายในเครื่องเดียว ตรวจการเปลี่ยน revision ขณะมีสตรีมและการปฏิเสธเมื่อเต็ม การทดลองนี้ไม่ใช่ผลวัด WAN หรือหลักฐานจำนวนจอที่รองรับ
- ยังไม่ยืนยันบัญชีจริง การเรียกเก็บเงินจริง การติดตั้งด้วย systemd/Compose บนเครื่องปลายทาง การใช้ GPU จริง ARM64 เครือข่ายภายนอก Safari/iPad หรือ Android WebView ในรุ่นรวม ไม่มีการรับประกัน 24 จอหรือการย้ายสถานะเกมข้ามเครื่อง
