# Cloud Controller

ใช้งานแบบ Manual หรือเพิ่มเครื่องเข้า Pool ได้โดยไม่ต้องเปิด Controller ส่วนนี้ใช้สำหรับจัดการบัญชีผู้ให้บริการจาก **จัดการคลาวด์ → บัญชีคลาวด์** เท่านั้น ต้องติดตั้งบนเครื่องที่แยกจาก Chromium และหน้าเว็บเกม ผู้มีคีย์จัดการมีอำนาจในทุกบัญชีที่ลงทะเบียนกับ Controller นั้น แยก Controller และไฟล์ลับตามเจ้าของหรือขอบเขตสิทธิ์

## เริ่มแบบอ่านอย่างเดียว

1. จาก `cloud/` ใช้ `npm ci --ignore-scripts` ก่อนติดตั้ง secret ใช้ Node.js ตั้งแต่ 22.12 และบัญชีบริการแยกที่ไม่มีสิทธิ์ root
2. นำ [ตัวอย่าง](../deploy/fleet.example.json) ไปเก็บนอกรีโป ปรับ `accounts` ให้ตรงบัญชีจริง ปิด `allowCreate`, `automation` และใช้ `allow: []` จนกว่าจะพร้อม ตรวจสิทธิ์อ่านและบัญชีด้วยรายการเครื่องก่อนเปิดสิทธิ์เขียน
3. ใช้ไฟล์ปกติ 0600 หรือ 0400 จาก secret manager ไม่ใช้ symlink กำหนด path เต็ม ตั้งโฟลเดอร์ส่วนตัว 0700 ให้บริการอ่าน credential ของแต่ละบัญชีได้ แต่เขียนได้เฉพาะโฟลเดอร์ journal ให้มีไฟล์เริ่มต้น `{"holds":[],"limits":{}}` เฉพาะการติดตั้งครั้งแรก อย่ารีเซ็ตเมื่ออัปเดต
4. สร้างคีย์จัดการจากค่าสุ่มอย่างน้อย 32 ไบต์แบบ base64url ไม่มี padding เก็บแยกจากคีย์เข้าเล่น, drain, TURN และ provider เปิด HTTPS ด้วย TLS reverse proxy บนเครื่องเดียวกัน ส่ง Host เดิมไป 127.0.0.1 พอร์ต 3100 อนุญาตเฉพาะ `/api/manage` ปิดการบันทึก header และ body จำกัดผู้เข้าถึงด้วย VPN หรือ firewall
5. ตัวอย่าง environment ไม่มีค่าคีย์จริง ใช้เฉพาะ origin ของหน้าตัวเล่นที่เชื่อถือได้ สำหรับ Web นี่คือหน้า HTTPS ของ Runtime ที่เปิดในแท็บใหม่ อย่าอนุญาตหน้าเกมหรือ wildcard

```bash
export WUT_CONTROLLER_ORIGIN=https://manage.example.org
export WUT_CONTROLLER_PLAYERS=https://wut-cloud.invalid,https://play.example.org
export WUT_MANAGER_KEY_FILE=/etc/wut-controller/manager.secret
export WUT_FLEET_FILE=/etc/wut-controller/fleet.json
export WUT_JOURNAL_FILE=/var/lib/wut-controller/journal.json
npm run controller
```

กรอก origin ของ Controller และคีย์จัดการในตัวเล่น ตรวจชื่อโดเมนก่อนกรอกเสมอ เลือกบัญชีและภูมิภาคเพื่อดูเครื่อง ทรัพยากรและคำสั่งที่เปิดไว้ ปุ่มเชื่อมต่อ Runtime เปิดฟอร์มเข้าเล่นแยก ต้องใช้คีย์เล่นของเครื่องนั้น ระบบไม่ส่ง secret ของผู้ให้บริการหรือข้อมูล environment ของ Pod ไปยังหน้าเว็บ

## บัญชีและสิทธิ์ขั้นต่ำ

ใช้ `id` เป็นชื่อบัญชีที่ไม่ซ้ำในเครื่องนี้ ใช้ `owner` จากผู้ให้บริการจริง ลงทะเบียนบัญชีเดียวหนึ่งครั้งต่อ Controller แล้วใช้หลาย Region ในรายการเดียว เปลี่ยนไฟล์ credential แบบ atomic เมื่อหมุนคีย์ ลบบัญชีออกจาก fleet และเพิกถอนคีย์กับผู้ให้บริการเมื่อเลิกใช้ ข้อมูลจะโหลดใหม่เมื่อเรียกครั้งต่อไป คำสั่งที่ส่งไปแล้วอาจทำงานต่อ

| provider | owner และขอบเขต | เนื้อหาไฟล์ JSON ส่วนตัวและสิทธิ์ |
| --- | --- | --- |
| `aws` | เลขบัญชี 12 หลัก ใส่ `regions` เช่น `["ap-southeast-1"]` | `accessKeyId`, `secretAccessKey` และ `sessionToken` สำหรับ STS ชั่วคราว แนะนำ IAM role ออกคีย์ชั่วคราว ตรวจด้วย GetCallerIdentity และให้ EC2 DescribeInstances, DescribeRegions, DescribeInstanceTypes เพิ่ม StartInstances, StopInstances, RebootInstances, TerminateInstances หรือ RunInstances เฉพาะที่จำเป็น จำกัด ARN, tag, launch template และ iam:PassRole หากต้องใช้ |
| `gcp` | Project ID ใส่ zone ใน `regions` เช่น `["asia-southeast1-b"]` | `accessToken` OAuth ชั่วคราว หรือ JSON ของ service account ที่มี `client_email` และ `private_key` เซ็น JWT ไปยัง Google OAuth โดยตรง ให้ compute.projects.get, instances.list, zones.list และสิทธิ์อ่าน machineTypes, acceleratorTypes, regions ตามที่ใช้ จำกัดสิทธิ์ start, stop, reset, insert, delete และ actAs ตาม template |
| `runpod` | ID จาก GET /v2/account ใช้ data center เป็น region | `token` พร้อม account:read และ pods:read เพิ่ม catalog:read, billing:read, pods:write เฉพาะตามงาน ตรวจ scope สำหรับ terminate กับผู้ให้บริการ |
| `digitalocean` | UUID ของบัญชี | `token` พร้อมสิทธิ์อ่าน account, droplet, size และ region เท่านั้น |

สำหรับบัญชีที่ไม่มี `hosts` จะแสดง inventory ได้ เพิ่มกฎใน `hosts` ทีละเครื่อง ระบุ immutable `id` จริง, `region`, `pool`, `origin` และ `allow` ที่เลือกจาก start, stop, restart, delete สำหรับ GCP ใช้ ID ตัวเลขในรูปสตริง และ zone เป็น region ห้ามใช้ชื่อเครื่องแทน ID การกดคำสั่งด้วยตนเองต้องพิมพ์ ID และยืนยันชื่อผู้ให้บริการ บัญชี Region เครื่อง และคำสั่งร่วมกัน ลบได้เฉพาะเมื่อ provider รายงานสถานะหยุดแล้ว การเริ่ม/หยุดและการสร้างเป็นคำขอ asynchronous ให้โหลด inventory ใหม่และตรวจ operation จริงก่อนสรุปผล

## การหยุดเครื่องและการปรับจำนวนเครื่อง

- stop และ restart ต้องใช้ `origin` แบบ HTTPS ที่ผู้ดูแลกำหนดล่วงหน้า ชื่อ DNS ต้อง resolve ได้เฉพาะ IP สาธารณะ Controller ตรวจทุกคำตอบและตรึง IP ของการเชื่อมต่อ ไม่รับ redirect หรือ URL จากคำสั่งผู้ใช้ ตั้ง `drainKeyFile` ให้ตรง `WUT_DRAIN_KEY_FILE` ของ Runtime และ `WUT_MACHINE_ID` ให้ตรง ID เครื่อง จำกัด `/internal/drain` ที่ reverse proxy ให้เข้าถึงได้เฉพาะ Controller ห้ามเปิด CORS หน้านี้
- เมื่อมีเกมหรือการจอง Runtime จะปฏิเสธการ drain ทันที เมื่อว่างจะหยุดรับเกมจนเริ่มโปรเซสใหม่ หากผู้ให้บริการไม่รับคำสั่งหลัง drain ให้ตรวจสถานะเครื่องและรายการใน journal ก่อนเริ่ม Runtime ใหม่ สำหรับโฮสต์ส่วนตัวที่มีเพียง IP ภายในให้หยุดเองในเครือข่ายที่ไว้ใจ
- ใน `hosts` เปิด `automation: true` เฉพาะเครื่องที่อนุญาต ระบุ `idleMinutes` เป็นจำนวนเต็มบวก หรือ `startUTC` และ `stopUTC` แบบ HH:MM เวลา UTC ตรวจทุก 30 วินาที คำสั่งตามกำหนดเวลาไม่รันย้อนหลัง เครื่องที่ยังมีเกมจะไม่ถูกหยุด
- หากเปิดทั้ง `automation` และ `onDemand` สำหรับเครื่องหรือ template ที่มี `pool` ปุ่มขอเพิ่มเครื่องจะตรวจช่องว่างในกลุ่มของบัญชีนั้นก่อน เปิดเครื่องเดิมที่อนุญาตได้ทีละเครื่อง แล้วจึงพิจารณาสร้างเครื่องเมื่อไม่มีเครื่องเดิมให้ใช้ คำสั่งนี้อาจมีค่าใช้จ่าย ให้ผู้ใช้ตรวจสถานะแล้วเชื่อมต่อ Runtime เมื่อพร้อม
- การสร้างใช้ `templates` ของผู้ดูแลที่กำหนด `id`, `name`, `region`, `pool`, `allowCreate: true` และราคาที่ตรวจแล้ว ใช้ `installsRuntime: true` เฉพาะ template ที่ติดตั้ง Runtime ไว้จริงหรือมี bootstrap ที่ตรวจแล้ว ไม่มีการส่ง shell script จากตัวเล่น AWS ใช้ `launchTemplateId` และเลข `version` ที่ตรึงไว้ Google ใช้ชื่อ `instanceTemplate` แบบ global ส่วน Runpod ใช้ `templateId` และเลือก `gpu` หรือ `cpu` อย่างเดียว ตัวอย่าง CPU ใช้ `{"id":"ชื่อจาก catalog","vcpuCount":4}` ระบุ `disk`, `cloud`, `mounts` ได้ตาม [API สร้าง Pod](https://docs.runpod.io/api-reference-v2/pods/create-a-pod) เมื่อสร้างเสร็จให้ลงทะเบียน ID และ origin จริงก่อนมอบสิทธิ์จัดการ

## งบและการกระทบยอด

ทุกสกุลเงินใน Controller รุ่นนี้เป็น USD แสดงอัตราต่อชั่วโมง ประมาณ 24 ชั่วโมงและ 730 ชั่วโมงแยกจากยอดใช้งานจริง หน้ากลุ่มคำนวณค่าใช้จ่ายช่วงมีเกมจากเวลาที่มีเซสชันอย่างน้อยหนึ่งรายการตั้งแต่เริ่ม Runtime ด้วยราคาปัจจุบัน ช่วงซ้อนกันนับครั้งเดียว การคิดเงินจริงอาจรวมเวลาที่ไม่มีเกมและ storage ที่ยังอยู่หลังหยุดเครื่อง

- ตั้ง `maxRunning` และ `reserveHours` อย่างน้อย 1 ต่อบัญชี กำหนด `budgets` ทั้งระดับ provider เช่น `runpod` และระดับบัญชี เช่น `runpod/studio` แต่ละรายการต้องมี `daily`, `monthly`, ยอดรวมจริง `spentDay`, `spentMonth`, `remainingStarts` ที่อนุญาตตามโควตา และ `asOf` แบบ ISO UTC ที่ตรวจสอบภายใน 15 นาทีของวันเดียวกัน เพิ่ม `credits` เพื่อแสดงข้อมูลเท่านั้น ในหน้าจอปรับเพดานได้ไม่เกินค่าของผู้ดูแล
- ใช้ระบบ billing/export ภายนอกที่เชื่อถือได้ป้อน snapshot ตามขอบเขตดังกล่าว ยอดควรรวมการใช้นอก Controller ด้วย ข้อมูล API เรียกเก็บเงินอาจล่าช้า ตัวเลขใน Runpod Billing เป็นประวัติ Pod จากผู้ให้บริการ ไม่ได้รวมค่าใช้จ่ายทุกประเภทของทั้งบัญชี และไม่เขียนทับ snapshot เอง
- สำหรับราคา operator ใส่ `rate` ใน host หรือ template พร้อม `asOf` และ `compute` หรือ `cpu`, `gpu`, `ram` แยกกัน เพิ่ม `storage`, `transfer`, `publicIP`, `turn`, `network`, `other` ในหน่วย USD ต่อชั่วโมง และ `stoppedHourly` แยกต่างหาก หากมีราคา compute จาก provider จะไม่บวก CPU/GPU/RAM ซ้ำ `freeVerified` ต้องเป็น true เมื่อผู้ดูแลยืนยันสิทธิ์และเงื่อนไขจริงเท่านั้น
- ระบบกันวงเงินอย่างน้อย `hourly × reserveHours` ก่อนส่ง start, restart หรือ create ตรวจงบทั้งสองชั้นและ spend rate ของ Runpod ไม่ใช่การรับประกันเพดานบิลระยะยาว ให้ตั้งงบเตือนและข้อจำกัดที่ผู้ให้บริการด้วย การหยุดอัตโนมัติจะไม่ตัดเกมที่กำลังเล่น
- ใช้ Controller หนึ่งโปรเซสต่อ journal บนดิสก์ถาวร หากการส่งคำสั่งคลุมเครือ รายการ `pending` จะบล็อกการส่งซ้ำ การสร้างถูกล็อกตาม ID ของ template และมีช่วงห้ามทำซ้ำ 120 วินาทีต่อเครื่อง ห้ามลองซ้ำจนกว่าจะตรวจผลกับผู้ให้บริการ
- ผู้ดูแลต้องหยุด Controller สำรอง journal เปรียบเทียบ `requestId`, `resultId`, `at` กับ inventory และยอดจริง ปรับ snapshot ให้ครอบคลุมภาระที่ยังเหลือก่อนปลดรายการที่กระทบยอดแล้ว หากยังต้องล็อก template ไว้ให้เก็บรายการ create โดยตั้ง `amount` เป็น null และ `pending` เป็น false เฉพาะเมื่อยืนยันผลและกระทบยอดเสร็จแล้ว จากนั้นเริ่ม Controller ใหม่

## เพิ่ม Adapter

เพิ่ม factory ใน `providers/` แล้วลงทะเบียนใน `providers/index.mjs` ระบุ `capabilities` เฉพาะที่ใช้งานได้จริง Implement `verify()`, `list()` และเฉพาะเมธอดที่ประกาศ เช่น `regions()`, `types(region)`, `quota(region)`, `billing()` และ `mutate(action, machine, template, requestId)` ใช้ endpoint คงที่และฉายข้อมูลเฉพาะฟิลด์สาธารณะ เพิ่ม fixture ก่อนเปิดสิทธิ์ ตัวเล่นไม่โหลดปลั๊กอินหรือโค้ดจากรายชื่อ provider
