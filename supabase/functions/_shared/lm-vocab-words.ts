// 皮可職場英文的單字（程式代號 lm_vocab_）：第一批 50 個，由簡單排到難，照順序每晚五個。
// 單字選自 TOEIC Service List 1.2 和 New General Service List 1.2（Browne、Culligan、Phillips；CC BY-SA 4.0，
// https://www.newgeneralservicelist.com ），有挑選和重新排序，這份挑選過的單字清單用同樣授權分享。
// 例句、翻譯是另外寫的，圖和發音放在私有儲存空間，不在這個授權範圍。對用戶只說「職場英文」，不提考試名稱。
// 加新字：接在最後面，不要插進中間（lm_vocab_users.lm_pos 記的是學到第幾個）。
export type LmvWord = {
  w: string; pos: string; zh: string; en: string; tr: string;
  /** 念起來一樣的字，聽寫成這些也算對。 */
  homo?: string[];
  /** 發音檔長度（毫秒）：單字、例句。 */
  ms: [number, number];
  /** 圖還在試畫的資料夾。 */
  trial?: true;
};
export const LMV_WORDS: LmvWord[] = [
  { w: 'airport', pos: 'n.', zh: '機場', en: 'Planes take off from this airport all night.', tr: '這座機場整晚都有飛機起飛。', ms: [542, 3056] },
  { w: 'passport', pos: 'n.', zh: '護照', en: 'The officer at the airport stamped my passport.', tr: '機場的海關人員在我的護照上蓋了章。', ms: [625, 3222] },
  { w: 'luggage', pos: 'n.', zh: '行李', en: 'He put his heavy luggage on the airport cart.', tr: '他把沉重的行李放到機場推車上。', ms: [542, 2875] },
  { w: 'suitcase', pos: 'n.', zh: '行李箱', en: 'He packed his clothes in a large suitcase.', tr: '他把衣服裝進一個大行李箱。', ms: [597, 2417], trial: true },
  { w: 'umbrella', pos: 'n.', zh: '雨傘', en: 'It is raining, so take an umbrella.', tr: '外面在下雨，帶把雨傘吧。', ms: [597, 2083], trial: true },
  { w: 'laptop', pos: 'n.', zh: '筆記型電腦', en: 'She opened her laptop to show us the slides.', tr: '她打開筆記型電腦，給我們看簡報。', ms: [528, 3069] },
  { w: 'calendar', pos: 'n.', zh: '日曆；行事曆', en: 'She circled her birthday on the calendar.', tr: '她在日曆上把自己的生日圈起來。', ms: [597, 2417] },
  { w: 'interview', pos: 'n.', zh: '面試', en: 'She wore a suit to her job interview.', tr: '她穿套裝去參加工作面試。', ms: [667, 2583] },
  { w: 'sign', pos: 'v.', zh: '簽名；簽署', en: 'Just sign your name on the last line.', tr: '在最後一行簽上你的名字就可以了。', ms: [486, 2250], homo: ['sine'] },
  { w: 'factory', pos: 'n.', zh: '工廠', en: 'Workers at this factory make car parts.', tr: '這間工廠的工人生產汽車零件。', ms: [528, 2694] },
  { w: 'waiter', pos: 'n.', zh: '服務生', en: 'The waiter brought our soup and two spoons.', tr: '服務生送來我們的湯和兩支湯匙。', ms: [458, 2917], trial: true },
  { w: 'chef', pos: 'n.', zh: '主廚；廚師', en: 'The chef cooked a special steak for our table.', tr: '主廚為我們這桌煎了一份特製牛排。', ms: [514, 3028] },
  { w: 'customer', pos: 'n.', zh: '顧客', en: 'A customer wants to return these shoes.', tr: '有位顧客想退這雙鞋。', ms: [625, 2611] },
  { w: 'elevator', pos: 'n.', zh: '電梯', en: 'Take the elevator to the tenth floor.', tr: '搭電梯到十樓。', ms: [583, 2569] },
  { w: 'package', pos: 'n.', zh: '包裹', en: 'A package from my aunt arrived in the mail.', tr: '我阿姨寄來的包裹送到了。', ms: [542, 2833] },
  { w: 'dentist', pos: 'n.', zh: '牙醫', en: 'My tooth hurts, so I\'ll see a dentist.', tr: '我牙齒痛，要去看牙醫。', ms: [556, 2472] },
  { w: 'repair', pos: 'v.', zh: '修理', en: 'A worker came to repair the broken elevator.', tr: '有位師傅來修理壞掉的電梯。', ms: [556, 2903] },
  { w: 'receipt', pos: 'n.', zh: '收據', en: 'Keep your receipt in case you want to return the shirt.', tr: '收據要留著，萬一你想退這件襯衫會用到。', ms: [514, 3208] },
  { w: 'cashier', pos: 'n.', zh: '收銀員', en: 'The cashier gave me my change and a receipt.', tr: '收銀員把找的零錢和收據給我。', ms: [420, 2764] },
  { w: 'receptionist', pos: 'n.', zh: '櫃檯接待人員', en: 'The receptionist at the front desk greeted us with a smile.', tr: '櫃檯接待人員帶著微笑迎接我們。', ms: [889, 3778], trial: true },
  { w: 'presentation', pos: 'n.', zh: '簡報', en: 'Anna used colorful slides during her sales presentation this morning.', tr: '安娜今天早上做業務簡報時，用了色彩豐富的投影片。', ms: [847, 4083] },
  { w: 'projector', pos: 'n.', zh: '投影機', en: 'Our projector broke, so we could not show the slides.', tr: '我們的投影機壞了，所以沒辦法播放簡報。', ms: [681, 3458] },
  { w: 'stapler', pos: 'n.', zh: '釘書機', en: 'Use the stapler to keep these pages together.', tr: '用釘書機把這幾頁釘在一起。', ms: [528, 3125] },
  { w: 'photocopy', pos: 'n.', zh: '影本', en: 'Bring your passport and a photocopy of its first page.', tr: '請帶你的護照和第一頁的影本。', ms: [653, 3486] },
  { w: 'contract', pos: 'n.', zh: '合約', en: 'Both sides signed the contract after the final meeting.', tr: '最後一次會議結束後，雙方簽了合約。', ms: [625, 3708] },
  { w: 'commuter', pos: 'n.', zh: '通勤族', en: 'Every commuter on this train looks tired at seven in the morning.', tr: '早上七點，這班火車上的每個通勤族看起來都很累。', ms: [611, 4431] },
  { w: 'escalator', pos: 'n.', zh: '手扶梯；電扶梯', en: 'Take the escalator up to the second floor.', tr: '搭手扶梯上二樓。', ms: [694, 2958] },
  { w: 'badge', pos: 'n.', zh: '識別證；名牌', en: 'Wear your name badge so visitors know who you are.', tr: '請戴上你的名牌，讓訪客知道你是誰。', ms: [542, 3153] },
  { w: 'conference', pos: 'n.', zh: '會議；研討會', en: 'Over three hundred doctors attended the medical conference in Tokyo.', tr: '三百多位醫生參加了在東京舉行的醫學研討會。', ms: [764, 4556] },
  { w: 'plumber', pos: 'n.', zh: '水電工', en: 'We called a plumber to fix the leaking kitchen pipe.', tr: '我們打電話請水電工來修廚房漏水的水管。', ms: [458, 3264] },
  { w: 'courier', pos: 'n.', zh: '快遞員', en: 'A courier on a motorcycle delivered the package to our office.', tr: '一位騎機車的快遞員把包裹送到我們辦公室。', ms: [542, 4292] },
  { w: 'shipment', pos: 'n.', zh: '一批貨物', en: 'The shipment of fresh fruit arrived at the port this morning.', tr: '那批新鮮水果的貨今天早上到港了。', ms: [611, 3778] },
  { w: 'warehouse', pos: 'n.', zh: '倉庫', en: 'The boxes are stored in a large warehouse near the port.', tr: '這些箱子存放在港口附近的大型倉庫裡。', ms: [694, 3681], trial: true },
  { w: 'invoice', pos: 'n.', zh: '請款單；發票', en: 'The supplier sent us an invoice for fifty office chairs.', tr: '供應商寄來五十張辦公椅的請款單。', ms: [542, 3458] },
  { w: 'pharmacist', pos: 'n.', zh: '藥師', en: 'The pharmacist told me to take this medicine after meals.', tr: '藥師告訴我這種藥要飯後吃。', ms: [708, 3542] },
  { w: 'technician', pos: 'n.', zh: '技術人員', en: 'A technician came to fix our broken copy machine.', tr: '一位技術人員來修理我們壞掉的影印機。', ms: [764, 3389] },
  { w: 'architect', pos: 'n.', zh: '建築師', en: 'The architect showed us her drawings of the new office building.', tr: '建築師給我們看她畫的新辦公大樓設計圖。', ms: [667, 4375], trial: true },
  { w: 'brochure', pos: 'n.', zh: '小冊子；手冊', en: 'This travel brochure has beautiful photos of the island\'s beaches.', tr: '這本旅遊小冊子裡有這座島海灘的美麗照片。', ms: [597, 4139] },
  { w: 'volunteer', pos: 'n.', zh: '志工', en: 'Each volunteer helped pick up garbage on the beach.', tr: '每位志工都幫忙在沙灘上撿垃圾。', ms: [625, 3250] },
  { w: 'excursion', pos: 'n.', zh: '短程旅遊；遊覽', en: 'Our hotel offers a one-day excursion by boat to a nearby island.', tr: '我們飯店有推出搭船到附近小島的一日短程旅遊。', ms: [694, 4194] },
  { w: 'blueprint', pos: 'n.', zh: '藍圖；設計圖', en: 'The architect spread the blueprint on the table to show us each floor.', tr: '建築師把設計圖攤在桌上，向我們說明每一層樓。', ms: [625, 4861] },
  { w: 'assemble', pos: 'v.', zh: '組裝', en: 'It took us an hour to assemble the desk with a screwdriver.', tr: '我們拿螺絲起子花了一個小時才把書桌組裝好。', ms: [583, 3806] },
  { w: 'renovate', pos: 'v.', zh: '翻修；整修', en: 'Next year, the owners will renovate the old hotel and add modern bathrooms.', tr: '業主明年將翻修這家老飯店，增設現代化的浴室。', ms: [625, 4750] },
  { w: 'generator', pos: 'n.', zh: '發電機', en: 'The hospital used a generator when the power went out.', tr: '停電時，醫院用了發電機供電。', ms: [708, 3764] },
  { w: 'auction', pos: 'n.', zh: '拍賣會；拍賣', en: 'The painting was sold at an auction to the highest bidder.', tr: '那幅畫在拍賣會上賣給了出價最高的人。', ms: [528, 3861] },
  { w: 'banquet', pos: 'n.', zh: '宴會', en: 'Three hundred guests enjoyed a ten-course banquet at the hotel.', tr: '三百位賓客在飯店參加宴會，享用了十道菜。', ms: [528, 4361] },
  { w: 'withdrawal', pos: 'n.', zh: '提款', en: 'She made a cash withdrawal from the ATM near the station.', tr: '她在車站附近的自動提款機提款。', ms: [667, 3556] },
  { w: 'congestion', pos: 'n.', zh: '壅塞', en: 'Traffic congestion made us an hour late for the meeting.', tr: '交通壅塞害我們開會遲到了一個小時。', ms: [764, 3931] },
  { w: 'diagnose', pos: 'v.', zh: '診斷', en: 'Doctors used a blood test to diagnose the cause of his fever.', tr: '醫生用驗血來診斷他發燒的原因。', ms: [597, 4264] },
  { w: 'questionnaire', pos: 'n.', zh: '問卷', en: 'Fill out this short questionnaire to tell us about your stay.', tr: '請填寫這份簡短的問卷，告訴我們您的住宿感想。', ms: [944, 4069] },
];
