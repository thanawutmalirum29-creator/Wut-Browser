# ติดตั้ง Wut Cloud Play บน VPS ด้วยคำสั่งเดียว (ทดลอง)

ใช้บน VPS Linux ส่วนตัวที่ได้รับอนุญาตให้เปิดบริการ HTTPS และ WebRTC เท่านั้น ไม่ใช่ GitHub Actions runner หรือคอมพิวเตอร์ที่ผู้ให้บริการบังคับจำกัดเครือข่าย ใช้บัญชี SSH ธรรมดาที่มี sudo และ systemd (ไม่ใช่ root) รองรับ Ubuntu 22.04/24.04/26.04 และ Debian 12/13 บน x86_64/ARM64 ตามสถาปัตยกรรม Playwright ต้องมี RAM และพื้นที่เพียงพอ

## Quick start

บน VPS Ubuntu/Debian ใหม่ รันทั้งบรรทัดครั้งเดียว:

```bash
sudo apt-get update && sudo apt-get install -y git && git clone --depth 1 --branch setup/vps-one-command https://github.com/thanawutmalirum29-creator/Wut-Browser.git "$HOME/Wut-Cloud-VPS" && bash -n "$HOME/Wut-Cloud-VPS/cloud/install-vps.sh" && bash "$HOME/Wut-Cloud-VPS/cloud/install-vps.sh"
```

ตัวติดตั้งดาวน์โหลด Node 22 LTS จาก nodejs.org พร้อมตรวจ SHA-256 จากรายการที่เผยแพร่บน HTTPS, ใช้ npm lockfile, ติดตั้ง Chromium ที่ตรงกับ Playwright, เปิด sandbox, รัน benchmark Orbit Catch หนึ่งเซสชันก่อนเปิดบริการ และสร้างคีย์สุ่ม 128 บิต (32 ตัวอักษร hex) เก็บเฉพาะในบัญชี VPS

ค่าเริ่มต้นทดลองสร้าง Cloudflare Quick Tunnel โดยไม่ต้องมีโดเมนหรือบัญชี Cloudflare เมื่อเชื่อมต่อสำเร็จจึงตั้ง WUT_ORIGIN ด้วยโดเมนจริงที่ได้รับ ตรวจ HTTP ภายในและ HTTPS ภายนอกก่อนแสดง URL/KEY ทั้งคู่ ห้ามใช้ api.trycloudflare.com เป็น origin เกม

Quick Tunnel เป็นบริการทดสอบ ไม่มีการรับประกัน uptime และ URL อาจเปลี่ยนเมื่อ restart ต้องมีเครือข่ายที่ผู้ให้บริการอนุญาต การตรวจ HTTPS ไม่ใช่หลักฐานว่า WebRTC ผ่านจากโทรศัพท์จริง

## เปิดเกมเพิ่มเติม (เมื่อได้รับอนุญาตจากเจ้าของเกม)

หากต้องการเพิ่ม Wolvesville ตั้งแต่ครั้งแรก ใช้คำสั่งด้านบน แต่แทนส่วนสุดท้ายด้วย:

```bash
WUT_ADD_WOLVESVILLE=1 bash "$HOME/Wut-Cloud-VPS/cloud/install-vps.sh"
```

การเพิ่มรายการเกมเป็นเพียงการตั้ง URL ไม่รับประกันว่า Wolvesville เล่นหรือล็อกอินได้: โฮสต์ 0.1.4 จำกัด origin, redirect, pop-up และ Service Worker ตาม cloud/README.md ห้ามข้ามข้อจำกัดหรือกฎของผู้ให้บริการเกม

## การใช้งานหลังติดตั้ง

- ดู URL และ KEY ปัจจุบัน: `bash "$HOME/Wut-Cloud-VPS/cloud/install-vps.sh" --show`
- ตรวจบริการ: `systemctl --user status wut-cloud-play.service --no-pager`
- ตรวจบันทึก: `journalctl --user -u wut-cloud-play.service -n 50 --no-pager`
- ตรวจ Tunnel: `tail -n 40 "$HOME/.config/wut-cloud/tunnel.log"`
- หยุดบริการ: `systemctl --user stop wut-cloud-play.service`
- เริ่มใหม่: `systemctl --user restart wut-cloud-play.service`
- ปิดการเริ่มหลังบูต: `systemctl --user disable --now wut-cloud-play.service`

บริการรันด้วย systemd user unit และเปิด linger ด้วย sudo เพื่อให้อยู่หลังปิด SSH หรือรีบูต VPS; ไม่ป้องกัน VPS ถูกหยุด/เรียกคืน และ Quick Tunnel URL ไม่ถาวร สคริปต์ไม่แก้ firewall หรือ security policy ไม่สร้าง VM หรือซื้อบริการคลาวด์ให้

ในแอป Android ใช้เมนูเล่นบนคลาวด์ ใส่ URL แบบ HTTPS และ KEY จาก VPS; iPad เปิด URL ใน Safari โดยตรง อย่าเผยแพร่ KEY หรือ settings.sh / connection.txt ไม่ควรเปิดให้กลุ่มที่ไม่ไว้ใจใช้ เพราะยังไม่มีเพดานจำนวนเซสชัน

## โหมดอื่นและเส้นทาง WebRTC

หากมี reverse proxy ที่ตั้ง HTTPS และส่ง Host เดิมไปยัง 127.0.0.1:3000 อยู่แล้ว:

```bash
WUT_MODE=existing WUT_ORIGIN=https://play.example.org bash "$HOME/Wut-Cloud-VPS/cloud/install-vps.sh"
```

หากต้องการทดสอบในเครื่องโดยไม่เปิดสาธารณะ:

```bash
WUT_MODE=local bash "$HOME/Wut-Cloud-VPS/cloud/install-vps.sh"
```

โหมด local ไม่ใช่ลิงก์สำหรับแอป Android ภายนอก หากต้องใช้ STUN/TURN ให้ตั้ง WUT_STUN, WUT_TURN, WUT_TURN_SECRET และ WUT_RELAY_ONLY ตาม cloud/README.md ก่อนรันตัวติดตั้งครั้งแรก อย่าใส่ secret ใน shell history; ใช้ read -rs และ export ใน shell ส่วนตัว ตัวติดตั้งไม่จัดหา TURN ให้และไม่เปิดพอร์ต UDP ให้อัตโนมัติ ให้ตั้งกฎ firewall ของ VPS/เครือข่ายอย่างเหมาะสมตามเส้นทางสื่อที่เลือก ใช้ TURN ที่มีการยืนยันตัวตนและได้รับอนุญาต หากต้องการระบบถาวรใช้ HTTPS origin ที่ควบคุมเองแทน Quick Tunnel

หาก benchmark หรือ public HTTPS check ไม่ผ่าน อย่าพยายามข้ามข้อจำกัดของโฮสต์ ให้ดู error และหยุดบริการหากไม่ต้องการให้ลอง restart ตัวติดตั้งยังไม่ได้ทดสอบ end-to-end บน Oracle Cloud จริง ณ การเพิ่มไฟล์นี้

อ้างอิง: [Cloud Play](README.md), [Playwright requirements](https://playwright.dev/docs/intro), [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
