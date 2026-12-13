# Compatibility matrix · Android 0.1.5 / Web 0.2.2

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
