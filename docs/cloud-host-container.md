# Wut Cloud Host 0.1.9 บน Container

## เชื่อมต่อโดยตรงจาก Android, Desktop และ Web Edition

ใช้เครื่อง Linux ที่ได้รับสิทธิ์ มี Docker Engine, Compose v2 และ Python 3.9 ขึ้นไป เปิดใช้ Docker หลังบูตและคง volume ข้อมูลไว้ แตกไฟล์ Cloud ZIP แล้วรันจากโฟลเดอร์หลัก

```sh
bash cloud/install-direct.sh
```

เมื่อโฮสต์ผ่านการตรวจ HTTPS และ WSS ที่ URL สาธารณะ คำสั่งจะแสดงรหัส `WUT1.` และ QR ในเทอร์มินัลส่วนตัวที่รองรับสีและตัวอักษร Unicode ใช้ได้ครั้งเดียวภายใน 10 นาที เมื่อส่งผลลัพธ์ผ่าน pipe หรือไฟล์จะได้เฉพาะรหัส ควรใช้เทอร์มินัลกว้างอย่างน้อย 120 คอลัมน์ และปรับขนาดตัวอักษรให้เห็นภาพครบหากบรรทัดตัด

1. บน Android เปิด **แท็บใหม่** บนเว็บหรือ Desktop เปิด **เล่นบนคลาวด์** วางรหัสจากเครื่องที่เชื่อถือได้แล้วกด **เชื่อมต่อ** หรือกด **สแกนรูป QR** แล้วเลือกรูป PNG, JPEG หรือ WebP ขนาดไม่เกิน 8 MiB จากเครื่อง เมื่ออ่านรูปสำเร็จ ระบบจะตรวจสอบและจับคู่อัตโนมัติ
2. ระบบอ่านรูปในอุปกรณ์ เครื่องจะต้องผ่านการตรวจ HTTPS และ WSS ทั้งสองช่องทางก่อนรับรหัส รูป QR มีสิทธิ์เหมือนรหัส หลีกเลี่ยงการบันทึกลง log การส่งผ่านบริการ QR ภายนอก และการสำรองรูปขึ้นคลาวด์อัตโนมัติ ลบรูปเมื่อใช้เสร็จ หากกล้องระบบอ่าน QR เป็นข้อความ สามารถนำข้อความมาวางได้โดยตรง แอปไม่ขอสิทธิ์กล้อง
3. เปิดเว็บไซต์ HTTPS เมื่อเครื่องพร้อม หรือเลือก **Auto Cloud** สำหรับแท็บใหม่ **เปลี่ยนชื่อ** จะตั้งชื่อเฉพาะในอุปกรณ์นี้ โดยคงรหัสเครื่องเดิมไว้ **เต็ม** หมายถึงโฮสต์ออนไลน์แต่ไม่มีที่รับแท็บเพิ่ม **ลืมเครื่อง** ลบข้อมูลจับคู่ภายในอุปกรณ์ ใช้คำสั่ง `revoke` ด้านล่างเพื่อถอนสิทธิ์บน Host
4. แต่ละอุปกรณ์ต้องใช้รหัสใหม่ หากเลย 10 นาทีหรือการเชื่อมต่อขาดระหว่างรับสิทธิ์ ให้ตรวจสอบรายการอุปกรณ์แล้วขอรหัสใหม่ด้วย `bash cloud/install-direct.sh code` การออกรหัสใหม่ยกเลิกรหัสที่ยังไม่ได้ใช้ สิทธิ์นี้ใช้กับแท็บเท่านั้น เจ้าของเครื่องอาจเห็นข้อมูลที่ป้อนในแท็บ

Pairing works through the host’s public HTTPS/WSS endpoint. Run the command in a private terminal. Paste the one-use code in **New tab** (Android) or **Cloud Play** (Web and Desktop), or select **Scan QR image** to connect using a local screenshot or photo. Delete the picture afterwards. Each code lasts ten minutes. For another device, generate a fresh code. The host can see your activity. A network behind carrier NAT needs a reachable endpoint or trusted HTTPS and WebSocket proxy. The installer cannot provision a public address or open provider firewalls.

| สภาพแวดล้อม | วิธีเลือกปลายทางและสิ่งที่ต้องเปิด |
| --- | --- |
| AWS EC2 | อ่าน Public IPv4 กับชื่อสาธารณะผ่าน IMDSv2 เท่านั้น ตรวจ DNS และลอง IP หากชื่อใช้ไม่ได้ |
| Google Compute Engine และ Azure VM | อ่าน External IP ของอินเทอร์เฟซแรกผ่าน metadata ของผู้ให้บริการ |
| Linux ทั่วไป | ใช้ชื่อเครื่องที่ชี้ไปยัง IPv4 สาธารณะของเครื่อง หรือใช้ IP โดยตรง หากต้องกำหนดเองใช้ `bash cloud/install-direct.sh host.example.org` |
| RunPod | เมื่อมี `RUNPOD_POD_ID` ใช้ HTTPS proxy ของ Pod ที่พอร์ต HTTP 8080 ต้องรองรับ WSS, Docker และ sandbox ของ Chromium เลือกพอร์ตที่เปิดอยู่ด้วย `WUT_PROXY_PORT` ได้ |
| HTTPS proxy อื่น | ตั้ง `WUT_PUBLIC_HTTPS_URL` เป็น URL หลักที่ไม่มี path และตั้ง route จาก HTTPS/WSS มาที่ 127.0.0.1 พอร์ต 8080 หรือ `WUT_PROXY_BIND` บนอินเทอร์เฟซส่วนตัว ใช้ Compose 2.24.4 ขึ้นไป จำกัดการเข้าถึง backend ไว้ที่ proxy ที่เชื่อถือได้ ต้องส่ง X-Forwarded-Proto เป็น https |

โหมด DNS และ IPv4 ให้ Caddy ขอและต่ออายุใบรับรอง Let's Encrypt อัตโนมัติ ใช้โปรไฟล์ shortlived สำหรับ IP และคง volume certificates ไว้ เปิด TCP 80 และ 443 ในกฎขาเข้าของเครื่องนี้เมื่อจำเป็น เครื่องต้องเข้าถึง URL ของตัวเองได้ หากใช้ NAT ที่ไม่รองรับให้เลือก HTTPS proxy ที่รองรับ WebSocket ตัวติดตั้งไม่เพิ่ม IP ใหม่ ไม่แก้บัญชีหรือกฎไฟร์วอลล์ของผู้ให้บริการ และไม่ใช้ใบรับรองส่วนตัวแทนใบรับรองที่เชื่อถือได้ ส่วน backend ของโหมด proxy ใช้ HTTP ภายในขอบเขตที่ผู้ให้บริการป้องกัน จึงห้ามเปิดพอร์ตนี้สู่สาธารณะโดยตรง

```sh
bash cloud/install-direct.sh health
bash cloud/install-direct.sh code
bash cloud/install-direct.sh devices
bash cloud/install-direct.sh revoke <DEVICE_FINGERPRINT>
bash cloud/install-direct.sh revoke
bash cloud/install-direct.sh disable
bash cloud/install-direct.sh enable
```

แทนที่ `<DEVICE_FINGERPRINT>` ด้วยรหัสอุปกรณ์ 16 หลักจาก `devices` ที่ตรงกับหน้ารายชื่อเครื่อง การเพิกถอนแบบไม่ระบุอุปกรณ์จะยกเลิกทุกเครื่องและรหัสที่ยังไม่ได้ใช้ การกดลืมเครื่องในแอปลบสิทธิ์บนอุปกรณ์นั้น ใช้คำสั่งเพิกถอนที่ Host เมื่อต้องการตัดสิทธิ์ฝั่งเซิร์ฟเวอร์ การติดตั้งซ้ำไม่ยกเลิกคำสั่งหยุดของเจ้าของ ใช้ `enable` แล้วขอรหัสใหม่เมื่อพร้อม

สถานะ `live` ระบุว่า Supervisor ตอบสนอง ภายหลังการติดตั้งอาจแสดง `Unreachable` จนมีอุปกรณ์ที่จับคู่ยืนยันช่องทางทั้งสองและเรียกดูเครื่องหรือใช้แท็บ การขอรหัสเองไม่ทำให้สถานะเป็น Online ทดสอบจากมือถือที่ปิด Wi-Fi โดยเปิดหน้าเกมที่คุณมีสิทธิ์ใช้ ดูภาพที่เปลี่ยนจากการแตะ สลับแท็บ ตัดและต่อเน็ตใหม่ แล้วตรวจว่าเกมเดิมยังอยู่ ปิดสิทธิ์เครื่องนั้นและตรวจว่าเข้าซ้ำไม่ได้ การทดสอบใน CI บน loopback ไม่ยืนยันอินเทอร์เน็ตจริง

## ทางเลือกสำหรับระบบ Gateway เดิม

อิมเมจสำหรับเจ้าของที่ต้องการให้บริการแท็บผ่าน [Public Gateway](../cloud/public/README.md) มี Node.js, Chromium, ฟอนต์ไทย, Runtime, Supervisor และ tini อยู่ในตัว เปิดได้โดยไม่ใช้ Desktop ไม่ต้องเปิดพอร์ตรับจากอินเทอร์เน็ต และไม่ต้องติดตั้ง Agent เพิ่ม การสร้างอิมเมจและการทดสอบในเครื่องไม่เรียก API สร้างเครื่องหรือเปิดบริการที่มีค่าใช้จ่าย

รุ่นนี้ยังไม่มีโดเมน Gateway ส่วนกลาง ไฟล์ `app/src/main/assets/cloud/network.json` ในซอร์สจึงว่าง เมื่อเจ้าของเปิด Host โดยไม่มี Gateway จะเห็น `Unreachable` และไม่มีการประกาศออนไลน์ ผู้จัดทำรุ่นกำหนด HTTPS origin หลักและสำรองที่ตรวจแล้วในไฟล์นี้ก่อน build ทั้งแอปและอิมเมจ หรือจัดส่งไฟล์เดียวกันให้ระบบติดตั้ง mount แบบอ่านอย่างเดียวที่ `/opt/wut/desktop/network.json` ผู้เล่นและเจ้าของไม่ต้องพิมพ์ที่อยู่หรือสร้างกุญแจเอง ห้ามใช้ IP ภายในหรือปิดการตรวจ TLS ในการติดตั้งจริง

## สร้างและตรวจบนเครื่อง Linux ที่มี Docker

ใช้คำสั่งจากโฟลเดอร์หลักของซอร์สหรือแพ็กเกจ Cloud ที่มีโครงสร้างเดียวกัน

```sh
docker build -f cloud/Dockerfile --target host -t wut-cloud-host:0.1.9 .
docker compose -f cloud/compose.host.yaml run --rm --no-deps host preflight
```

การเลือก `--target host` สำคัญ เพราะ default target ยังคงเป็น Runtime เดิมที่ใช้กับ `cloud/compose.yaml` ระบบตรวจสอบจะเปิด Chromium ที่มี sandbox สร้างหน้าในหน่วยความจำ และจับภาพก่อนอนุญาตให้ Host ลงทะเบียน

ทดสอบการลงทะเบียนโดยใช้ Gateway จริงบน loopback ภายใน Container แยกจากเครือข่ายภายนอก ต้องใช้ Node.js 22.12 ขึ้นไปสำหรับสคริปต์ทดสอบบนเครื่อง build เท่านั้น

```sh
npm --prefix cloud/public ci --ignore-scripts
node cloud/deploy/container-smoke.mjs wut-cloud-host:0.1.9
```

การทดสอบใช้ volume ชั่วคราวและไม่เผยแพร่พอร์ต ตรวจการค้นพบเครื่อง, health, การเริ่ม Container ใหม่โดยใช้ Machine ID เดิม, การปิดโดยเจ้าของ, การไม่เปิดซ้ำหลัง restart และการอนุญาตใหม่ ผลนี้ไม่ยืนยันการติดตั้งบนผู้ให้บริการใดหรือการเล่นเกมจริง

## การเปิด ปิด และตรวจสถานะ

คำสั่งต่อไปนี้สำหรับผู้ดูแลหลังจากได้รับอนุญาตให้เปิด Host แล้ว

```sh
WUT_HOST_ENABLED=1 docker compose -f cloud/compose.host.yaml up -d host
docker compose -f cloud/compose.host.yaml exec -T host node deploy/container.cjs health
docker compose -f cloud/compose.host.yaml exec -T host node deploy/container.cjs ready
```

| การตั้งค่า | ผล |
| --- | --- |
| ไม่กำหนด `WUT_HOST_ENABLED` | อ่านความยินยอมเดิมจาก volume เครื่องใหม่เริ่มในสถานะปิด |
| `WUT_HOST_ENABLED=1` | ให้สิทธิ์ครั้งแรกเฉพาะ volume ที่ยังไม่มีการตั้งค่า ความยินยอมที่เคยถูกเพิกถอนยังคงถูกปิด |
| `WUT_HOST_ENABLED=0` | ปิด บันทึกการเพิกถอน และไม่รับคำสั่งเปิดใน deployment นี้ |
| `WUT_SESSION_LIMIT` | จำนวนแท็บสูงสุดที่เจ้าของอนุญาต ระบบยังจำกัดตาม CPU หน่วยความจำและเพดานของ Runtime |
| `WUT_MIN_FREE_MIB` | จำนวน MiB ที่กันไว้ก่อนรับแท็บใหม่ |

`health` ตรวจว่า Supervisor ตอบสนองและ Runtime ที่เปิดใช้งานส่ง heartbeat ล่าสุดภายใน 15 วินาที การหลุดจาก Gateway จึงไม่ทำให้รีบูตเครื่อง `ready` ต้องมีสถานะ `Online` ด้วย เมื่อ Gateway กลับมา Runtime จะลงทะเบียนใหม่เอง ขณะตรวจให้ดู `enabled`, `status` และ `live` ประกอบกัน หาก Runtime ล้ม Supervisor จะหน่วงการเริ่มใหม่จาก 2 วินาทีถึง 120 วินาที หาก Supervisor หยุดทำงาน Compose ใช้ `restart: unless-stopped` Docker ไม่เริ่ม Container ใหม่จากสถานะ unhealthy เพียงอย่างเดียว เมื่อใช้ orchestrator ให้ใช้ `health` สำหรับ liveness และ `ready` สำหรับ readiness แยกกัน

เจ้าของสามารถปิดด้วยคำสั่งแรก เปิดใหม่เมื่ออนุญาตด้วยคำสั่งที่สอง ทั้งสองทำงานภายในเครื่องเท่านั้น

```sh
docker compose -f cloud/compose.host.yaml exec -T host node deploy/container.cjs disable
docker compose -f cloud/compose.host.yaml exec -T host node deploy/container.cjs enable
```

เมื่อต้องการหยุดเพื่อบำรุงรักษา ใช้ `docker compose -f cloud/compose.host.yaml stop host` เพื่อคงสิทธิ์ที่เคยให้ไว้ หากต้องการยกเลิกการแบ่งปันถาวร ให้ใช้ `disable` ก่อน รอจนสถานะเป็น `Offline` และไม่มีรายชื่อเครื่องบน Gateway จึงหยุด Container

## พื้นที่จัดเก็บและความปลอดภัย

* ใช้ volume แยกต่อเครื่องที่ `/var/lib/wut` ให้บัญชี `node` (UID/GID 1000) อ่านเขียนได้แต่เพียงผู้เดียว ต้องรองรับการเขียนไฟล์แบบ atomic rename และการล็อกของ Chromium ห้ามใช้ volume เดียวกับหลาย replica พร้อมกัน ห้ามคัดลอก identity ไปยังเครื่องอื่น ใช้พื้นที่เข้ารหัสที่พักข้อมูลและจำกัดผู้เข้าถึงข้อมูลสำรอง
* กุญแจ Ed25519 ระบุตัวเครื่องแยกจากบันทึกแท็บที่เข้ารหัส ข้อมูลเว็บในโปรไฟล์ Chromium ยังต้องพึ่งการป้องกันของ volume อย่า mount ไฟล์ส่วนตัว บัญชีคลาวด์ หรือ Docker socket เข้าไปใน Container การ restart อาจกู้ URL และโปรไฟล์ที่ยังไม่หมดอายุได้ภายในช่วงประมาณสามนาที หน้าเว็บต้องเริ่มทำงานใหม่ ไม่รับประกันการกู้หน่วยความจำหรือสถานะเกมสด การปิดโดยเจ้าของจะเพิกถอนสิทธิ์แท็บเดิมและล้างโปรไฟล์ผู้เล่น โดยคงกุญแจประจำเครื่องไว้
* ใช้ Linux ที่รองรับ user namespaces, Chromium sandbox และ seccomp ใช้บัญชี non-root, `cap_drop: ALL`, `no-new-privileges`, root filesystem แบบอ่านอย่างเดียว พื้นที่ชั่วคราวและ shared memory ตามตัวอย่าง ห้ามแก้ preflight ที่ล้มเหลวด้วยการเปิด privileged, ปิด sandbox หรือปิด seccomp เลือกเครื่องที่รองรับแทน ควรเพิ่มกฎเครือข่ายระดับผู้ให้บริการเพื่อแยก LAN, metadata และเครือข่ายจัดการออกจาก Host
* [โปรไฟล์ seccomp](../cloud/deploy/container-seccomp.json) มาจาก [Moby default](https://github.com/moby/profiles/blob/a0fa70805f742f7da15b367770d802ea2a86c68b/seccomp/default.json) ตาม [Apache 2.0](../cloud/deploy/container-seccomp.LICENSE) โดยจำกัด unshare ไว้ที่ CLONE_NEWUSER สำหรับตรวจความพร้อม และอนุญาตให้ Chromium ใช้ chroot ภายใน user namespace ที่สร้างใหม่เพื่อจำกัดการเข้าถึงไฟล์ โปรเซสชั้นนอกไม่มี CAP_SYS_CHROOT ตรวจซ้ำเมื่อเปลี่ยน Docker, kernel หรือ Chromium
* การเชื่อมต่อออกใช้ WSS สำหรับ Gateway, HTTPS สำหรับเว็บไซต์ และ DNS ที่เชื่อถือได้ ผู้ดูแลอาจจัดส่ง `machine/turn.json` เป็น secret เฉพาะเครื่องสำหรับ TURN ผ่าน TLS ตามรูปแบบใน `desktop/host/sender.mjs` เมื่อไม่มี TURN ให้ใช้ Snapshot การตั้งค่านี้ไม่ให้สิทธิ์จัดการเครื่องแก่ผู้เล่น

## การเลือกผู้ให้บริการ

| สภาพแวดล้อม | เงื่อนไขก่อนนำไปใช้ |
| --- | --- |
| RunPod | เลือก Pod ที่รันต่อเนื่องและรองรับ policy ของ Chromium ให้ผู้ให้บริการคง entrypoint กับ volume ตามข้างต้น ไม่ต้องมี HTTP proxy หรือ public port ถ้าบังคับ root หรือไม่อนุญาต user namespace ให้ถือว่ายังไม่รองรับเครื่องนั้น |
| AWS | ใช้ EC2 ที่มี Docker หรือ ECS บน EC2 ที่กำหนด namespace policy และพื้นที่ถาวรได้ ผูก volume กับ Host เดิม ใช้เครือข่ายขาออกและปิดการเข้าถึง instance metadata จาก Container |
| Google Cloud | ใช้ Compute Engine หรือ GKE บน node ที่กำหนด seccomp profile และ persistent disk ได้ แยก identity ต่อ replica และใช้การสลับรุ่นที่ไม่เปิดสอง replica บน volume เดียวกัน |
| ผู้ให้บริการอื่น | ต้องรันโปรเซสต่อเนื่อง รองรับ SIGTERM, volume และ sandbox ตามที่ระบุ ทดสอบ preflight และการเชื่อมต่อจริงก่อนเปิดให้บริการ |

ยังไม่ได้ตรวจบน RunPod, AWS หรือ Google Cloud จริง ห้าม provision ทรัพยากรที่คิดค่าใช้จ่ายโดยไม่มีการอนุมัติ Gateway ติดตั้งแยกตาม [คู่มือ Gateway](../cloud/public/README.md) เมื่อวางไว้หลัง Cloudflare ให้ทดสอบ WebSocket, TLS, origin และการตัดต่อการเชื่อมต่อกับทั้งสอง Gateway ก่อนแจกจ่ายการตั้งค่า
