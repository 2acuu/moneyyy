'use strict';
/* =====================================================================
 * scenes/fraud.js — 防詐中心（antifraud）＋「隨機詐騙事件」介面（FraudCenter）
 *
 * 一、防詐中心（場景 id：antifraud，從理財鎮進入）
 *   六個主題：假投資、解除分期付款、網拍與假賣場、假交友、簡訊釣魚、租屋詐騙
 *   每個主題的教學有 3 頁：① 案例（對話情境＋手法拆解）② 詐騙警訊 ③ 正確做法與求助管道
 *   3 頁都看完才能挑戰；挑戰＝情境選擇題，五題全對才發獎金（每主題只領一次，記在 progress.quizCleared）；
 *   答錯不扣錢，但要把教學重新看完才能再挑戰。每次挑戰花費 CONFIG.ACTIONS.quiz（1 AP、1 小時、體力 −3）。
 *   題目來源：data/questions_fraud.js 的 FRAUD_QUESTIONS ＋ questions.js 的 QUESTIONS（依 set 合併、以 id 去重）。
 *   每題解析都要包含「詐騙警訊」與「正確做法」（FRAUD_QUESTIONS 由 validate() 檢查）。
 *
 * 二、隨機詐騙事件介面（給 events.js 的 EventEngine 呼叫）
 *   FraudCenter.fire(id?, { force, scene })   顯示一件詐騙事件；回傳 true＝已彈出，false＝這次不出
 *   FraudCenter.chance()                      建議的觸發機率（FRAUD_RULES.eventChance）
 *   FraudCenter.summary()                     期末回饋用的統計
 *   事件是「選擇題式」的：玩家的選擇決定結果（fallen 被騙扣款／risky 驚險／avoided 識破），沒有骰子。
 *   被騙：從現金 → 活存扣款（計入 totalSpend、stats.fraudLoss／fraudFallen），之後可選擇報案（有機會追回一部分）；
 *   識破：stats.fraudAvoided++。完整紀錄在 player.stats.fraud。
 *
 * 載入位置：weekly.js、bank.js 之後（用到 fillDefaults、tpl、Day、FINANCE_TOWN_BUILDINGS），main.js 之前。
 * 資料：題目在 data/questions_fraud.js；教學與事件資料在本檔「資料區」。
 * ===================================================================== */

fillDefaults(CONFIG.ACTIONS, { quiz: { label: '理財挑戰', ap: 1, hours: 1, energy: -3 } });

/* =====================================================================
 * 資料區
 * ===================================================================== */
const FRAUD_RULES = {
  eventChance: 0.2,            // 建議給 events.js 用的觸發機率
  minGapWeeks: 2,              // 兩次詐騙事件之間至少隔幾週（force 例外）
  minAvailToFire: 500,         // 現金＋活存低於這個數字就不出事件（沒錢可騙，只會變成說教）
  recoverIfReported: 0.25,     // 被騙後立刻報案，追回的比例（遊戲簡化；現實不保證追得回）
  reportMood: 3,               // 報案後心情
  noReportMood: -3             // 沒報案心情
};

const FRAUD_PAGES = [
  { id: 'case',  label: '① 案例' },
  { id: 'flags', label: '② 詐騙警訊' },
  { id: 'act',   label: '③ 正確做法' }
];

// 每個主題都適用的求助管道與「被騙了」處理
const FRAUD_COMMON = {
  help: ['165 反詐騙諮詢專線：不確定就先打來問', '銀行客服（卡片背面電話）：通報止付、停卡', '110 或派出所：已經被騙時報案、備案'],
  fallen: ['立刻停止匯款，不要再付任何「解凍費」', '保留對話截圖、轉帳明細、帳號與網址', '通知銀行止付，再撥 165 或報案', '改密碼、卡片掛失，避免二次受害']
};

/*
 * 教學主題
 *   id：和 QUIZ_SETS／FRAUD_QUESTIONS 的 set 相同；ids：額外借用 questions.js 的題目 id
 *   chat：案例對話（w = 'them' 對方／'me' 你／'sys' 系統說明），每段 ≤ 約 40 字、最多 7 段
 *   steps：詐騙手法拆解（4 點）；flags：詐騙警訊（最多 6 個，t＝標題、d＝說明）；acts：正確做法
 */
const FRAUD_TOPICS = [
  { id: 'fraud_inv', icon: '📈', name: '假投資', tag: '穩賺不賠的投資群組', quizTitle: '假投資防詐挑戰', ids: [],
    desc: '群組、專用 App、老師帶單，最愛鎖定想賺外快的大學生。',
    chatTitle: 'LINE 群組・「飆股學院」',
    chat: [
      { w: 'sys',  t: '陌生帳號把你拉進「飆股學院」群組（183 人）' },
      { w: 'them', t: '老師：跟著我操作，本週平均獲利 23%！' },
      { w: 'them', t: '學員小美：上週投 5 萬，已經賺 1.2 萬了 [截圖]' },
      { w: 'them', t: '助理：想跟單請下載專用 App，今天內入金享內部額度' },
      { w: 'me',   t: '我只有打工存的 2 萬…' },
      { w: 'them', t: '助理：先投 1 萬試試，隨時可以提領，保證不賠！' }
    ],
    steps: [
      '廣撒網：社群貼文、陌生私訊或「傳錯訊息」，把你拉進投資群組。',
      '暖場：假學員輪流貼獲利截圖，製造「大家都在賺」的氣氛。',
      '小額嘗甜頭：App 顯示帳面獲利，小額出金也很順利。',
      '加碼套牢：等你投入更多，就以「稅金、保證金、解凍費」為由不讓你出金。'
    ],
    flags: [
      { t: '保證獲利、穩賺不賠', d: '合法投資一定有風險，沒有人能保證報酬。' },
      { t: '陌生人拉群組、老師帶單', d: '正規業者不會透過陌生訊息招攬，更不會私下帶單。' },
      { t: '獲利截圖與熱烈討論', d: '截圖、直播、學員都能造假，常是詐騙集團自己的人。' },
      { t: '要你下載不明 App 或匯到個人帳戶', d: '收款戶名和公司毫無關係，就是警訊。' },
      { t: '限時、限額的內部名額', d: '製造急迫感，讓你來不及查證或跟家人商量。' },
      { t: '出金要先繳稅金／保證金', d: '這是二次詐騙，繳了只會被要求繼續付。' }
    ],
    acts: [
      '先停下來：不點連結、不匯款、不下載 App。',
      '查證業者：到金管會官網查是不是核准設立的合法業者。',
      '用「報酬越高、風險越高」檢查：高報酬又零風險，本身就不合理。',
      '先跟家人或同學討論，別在別人催促下做決定。',
      '已經匯款：保留對話與轉帳紀錄，立刻打 165 並通知銀行。'
    ] },

  { id: 'fraud_cs', icon: '📞', name: '解除分期付款', tag: '假客服要你去 ATM', quizTitle: '', ids: [],
    desc: '假客服知道你的訂單，一路轉接銀行、警察，要你「解除設定」。',
    chatTitle: '來電・自稱購物平台客服',
    chat: [
      { w: 'sys',  t: '來電顯示：02-xxxx-xxxx（自稱購物平台客服）' },
      { w: 'them', t: '客服：您昨天買的球鞋，被誤設成 12 期分期付款。' },
      { w: 'them', t: '客服：每月會扣 2,980 元，要請銀行專員協助解除。' },
      { w: 'me',   t: '什麼？我明明是一次付清的…' },
      { w: 'them', t: '銀行專員：請到 ATM 依我的指示操作，才能取消扣款。' },
      { w: 'me',   t: '好…我現在馬上去！' }
    ],
    steps: [
      '取得個資：用外洩的訂單資料（品項、金額、收件地址）取信於你。',
      '製造恐慌：「重複扣款、每月被扣」，逼你立刻處理。',
      '轉接冒充：客服轉銀行、再轉警察或金管會，增加可信度。',
      '操作轉帳：指示你到 ATM 或網銀「解除設定」，其實是在轉帳給詐騙集團。'
    ],
    flags: [
      { t: '對方精準說出你的訂單', d: '個資外洩很常見，講得出訂單不代表他是真客服。' },
      { t: '「誤設分期、重複扣款」', d: '真的有問題，客服也不會叫你去 ATM 處理。' },
      { t: '要你去 ATM 或網銀操作', d: 'ATM 沒有「解除分期付款」功能，一律是轉帳。' },
      { t: '層層轉接銀行、警察', d: '分角色演出，讓你以為事態嚴重。' },
      { t: '要驗證碼、密碼或連結', d: '簡訊驗證碼（OTP）等同交易授權，絕對不能唸給任何人。' },
      { t: '叫你「保密」「不要掛電話」', d: '目的是不讓你有機會查證或問家人。' }
    ],
    acts: [
      '先掛斷：任何要你立刻操作 ATM／網銀的來電，一律掛斷。',
      '自己查證：從官方 App 或官網找客服電話撥打，不要回撥對方給的號碼。',
      '登入購物 App 與銀行 App 查訂單和扣款明細，通常根本沒有問題。',
      '驗證碼、密碼、卡片資料，絕對不提供給任何人。',
      '還是不確定：撥 165 諮詢。'
    ] },

  { id: 'fraud_shop', icon: '🛒', name: '網拍與假賣場', tag: '低價賣場・私下交易', quizTitle: '', ids: [],
    extraHelp: '購物平台 App 內客服：檢舉可疑賣場',
    desc: '超低價、先匯款、加 LINE 私下交易，連「假買家」也會騙賣家。',
    chatTitle: '二手平台聊聊・商品：全新 AirPods 2,800 元',
    chat: [
      { w: 'them', t: '賣家：全新未拆，市價 5,990，今天限量 3 組' },
      { w: 'them', t: '賣家：平台抽成高，加 LINE 私下轉帳更便宜' },
      { w: 'me',   t: '可以面交嗎？' },
      { w: 'them', t: '賣家：我在外縣市出差，先匯款我馬上寄出' },
      { w: 'them', t: '賣家：怕你不放心，傳身分證給你 [圖片]' },
      { w: 'sys',  t: '你的錢已經匯出，賣場帳號隔天消失了' }
    ],
    steps: [
      '低價誘惑：價格遠低於行情，或用「限量、搶先」製造稀缺感。',
      '離開平台：引導加 LINE、私下轉帳，讓平台無法保護你。',
      '建立信任：傳證件、假評價、假匯款截圖。',
      '收錢消失，或以「認證、解凍」為由再騙一次；也有假買家騙賣家點「金流認證」連結。'
    ],
    flags: [
      { t: '價格低得不合理', d: '天下沒有白吃的午餐，限量加先匯款更要小心。' },
      { t: '引導私下交易、加 LINE', d: '離開平台就沒有訂單紀錄與款項保障。' },
      { t: '只收轉帳、要先匯全額', d: '熱門商品（演唱會門票、3C）最常見。' },
      { t: '假買家：「請你完成認證」', d: '賣家收款不需要認證，連結多半是釣魚網站。' },
      { t: '傳證件、截圖當保證', d: '身分證、票面與匯款截圖都能偽造。' },
      { t: '新帳號、評價可疑', d: '沒有交易紀錄、好評內容雷同。' }
    ],
    acts: [
      '留在平台內交易，使用平台的付款保障（貨到付款、保管款項）。',
      '面交選人多的公共場所，當面驗貨後再付款。',
      '買家說「多匯了，請退差額」：以自己帳戶實際入帳為準。',
      '不點「認證」「客服」連結；需要客服就從 App 內找。',
      '疑似受騙：保留賣場網址、對話與匯款紀錄，撥 165。'
    ] },

  { id: 'fraud_date', icon: '💘', name: '假交友', tag: '完美對象的感情陷阱', quizTitle: '假交友防詐挑戰', ids: ['fraud_inv_03'],
    desc: '交友軟體上的「外派工程師」，先經營感情，再引導投資或借錢。',
    chatTitle: '交友軟體・「Kevin，外派工程師」',
    chat: [
      { w: 'them', t: 'Kevin：我外派在海外，工作很忙，但很想認識你' },
      { w: 'them', t: 'Kevin：每天跟你聊天，是我最放鬆的時刻 ❤️' },
      { w: 'me',   t: '可以視訊嗎？' },
      { w: 'them', t: 'Kevin：訊號不好，改天！我教你一個賺錢方法' },
      { w: 'them', t: 'Kevin：我叔叔的虛擬貨幣平台有內線，我投了 50 萬' },
      { w: 'me',   t: '我只有 1 萬多耶…' }
    ],
    steps: [
      '包裝人設：外派工程師、軍醫、海外創業，照片多半是盜用的。',
      '經營感情：每天噓寒問暖、稱呼親密，讓你產生依賴。',
      '引導投資或借錢：分享「穩賺內線」，或突然遇到急事向你借錢。',
      '養套殺：先讓你小額獲利，再讓你加碼，最後平台打不開、人間蒸發。'
    ],
    flags: [
      { t: '始終不能見面或視訊', d: '藉口網路差、時差、工作忙；照片可能是盜用的。' },
      { t: '感情進展特別快', d: '才聊幾週就稱呼親密、談未來。' },
      { t: '話題導向投資、博弈、借錢', d: '「內線」「穩賺」「幫我周轉」都是常見話術。' },
      { t: '邀你下載指定平台', d: '網址陌生，客服只在 LINE 上。' },
      { t: '叫你不要跟別人說', d: '目的是隔絕家人朋友的提醒。' },
      { t: '小額先出金成功', d: '讓你放下戒心，之後才要你投入大額。' }
    ],
    acts: [
      '要求視訊，並用以圖搜圖查他的照片是不是盜用。',
      '對沒見過面的網友，不借錢、不投資、不代為轉帳。',
      '把「他要我投資」告訴朋友或家人，旁人比較看得清楚。',
      '要投資就自己到合法管道開戶，不用網友給的連結。',
      '已經匯款：停止再匯，保留紀錄，撥 165。'
    ] },

  { id: 'fraud_sms', icon: '✉️', name: '簡訊釣魚', tag: '假物流・假電信費簡訊', quizTitle: '簡訊釣魚防詐挑戰', ids: ['fraud_misc_02', 'fraud_misc_08'],
    extraHelp: '電信、物流官方 App：從這裡查帳單與包裹',
    desc: '假郵局、假電信費、假罰單，點進去的網站和官網長得一模一樣。',
    chatTitle: '簡訊・寄件者：+886 9xx xxx xxx',
    chat: [
      { w: 'them', t: '【中華郵政】您的包裹地址不完整，請於 24 小時內補填，否則退回。' },
      { w: 'them', t: 'http://post-tw.xxxx.top（短網址）' },
      { w: 'me',   t: '我最近剛好有網購…（點開連結）' },
      { w: 'them', t: '（假網站）請輸入姓名、卡號與簡訊驗證碼' },
      { w: 'sys',  t: '你輸入的驗證碼，等於授權對方刷你的卡' }
    ],
    steps: [
      '冒充機構：物流、電信、電費、eTag、銀行、政府單位。',
      '製造急迫：「24 小時內」「逾期罰款」「帳戶將被停用」。',
      '導向假網站：外觀和官網幾乎一樣，網址卻不同。',
      '騙取資料：卡號、密碼、驗證碼一輸入，立刻被盜刷或轉走。'
    ],
    flags: [
      { t: '來路不明的短網址或連結', d: '官方簡訊通常不會要你登入或輸入卡號。' },
      { t: '催促「24 小時內」「逾期罰款」', d: '製造壓力，讓你沒空想。' },
      { t: '網址和官網不一樣', d: '多一個字母、換個結尾，就是偽造網站。' },
      { t: '要填信用卡號與簡訊驗證碼', d: '驗證碼是交易授權，不是身分確認。' },
      { t: '你其實沒有網購或欠費', d: '廣發簡訊總會碰到剛好有包裹的人，別因此就相信。' },
      { t: '冒充你熟悉的機構', d: '郵局、電信、電費、eTag 都常被冒用。' }
    ],
    acts: [
      '不點連結：用自己安裝的官方 App，或手動輸入網址查詢。',
      '先想：我真的有這筆包裹或欠費嗎？沒有就直接刪除。',
      '要查就自己登入 App，別用簡訊裡的電話回撥。',
      '已輸入卡號或驗證碼：立刻聯絡銀行停卡，並撥 165。',
      '開啟垃圾簡訊過濾，並替重要帳號設定兩步驟驗證。'
    ] },

  { id: 'fraud_rent', icon: '🏠', name: '租屋詐騙', tag: '低價套房先匯訂金', quizTitle: '租屋詐騙防詐挑戰', ids: ['fraud_misc_05'],
    extraHelp: '學校學務處賃居輔導：協助確認房源',
    desc: '照片是盜用的，房東「人在國外」，還沒看房就要你先付錢。',
    chatTitle: '租屋社團私訊・雅房 4,500／月，含水電網路',
    chat: [
      { w: 'them', t: '房東：近學校走路 5 分鐘，今天剛釋出' },
      { w: 'me',   t: '想看房，這週末可以嗎？' },
      { w: 'them', t: '房東：我人在國外，委託代管人交鑰匙' },
      { w: 'them', t: '房東：很多人在問，先匯訂金 4,500 保留房間' },
      { w: 'me',   t: '可以先簽約再付款嗎？' },
      { w: 'them', t: '房東：不行，沒付就轉給下一位了' }
    ],
    steps: [
      '盜用照片與地址，張貼遠低於行情的房源。',
      '以「人在國外」「代管人」為由，不讓你見到屋主。',
      '製造搶手感：「很多人在問、今天最後一天」。',
      '收訂金或押金後封鎖；有時還騙你傳身分證，之後被冒用。'
    ],
    flags: [
      { t: '租金遠低於行情', d: '比附近同條件房源便宜很多，先多比價。' },
      { t: '房東在國外、只能線上聯絡', d: '拒絕見面、視訊或實地看房。' },
      { t: '看房前就要訂金', d: '還沒看到房子、也沒簽約，就要你匯款。' },
      { t: '要你匯到私人帳戶', d: '戶名和房東不一致，或戶名是別人。' },
      { t: '催促「今天最後一位」', d: '製造搶手感，讓你來不及查證。' },
      { t: '要身分證正反面照片', d: '可能被拿去冒辦手機門號或貸款。' }
    ],
    acts: [
      '實地看房，並確認房東本人身分與房屋所有權（權狀或謄本）。',
      '簽約後再付款，匯到房東本人帳戶，並保留契約與收據。',
      '押金依規定最多 2 個月租金；超過就要多問一句。',
      '必須提供身分證影本時，註明「僅供租屋使用」與日期。',
      '不確定時，請學校賃居輔導或學務處協助確認。'
    ] }
];

/*
 * 隨機詐騙事件（給 FraudCenter.fire 使用）
 *   trigger：{ minWeek, weight, cooldownWeeks }
 *   choices（2–3 個，顯示時會打亂順序）：
 *     label（按鈕字 ≤ 6 字）、desc（一句說明 ≤ 20 字）、
 *     outcome：'fallen'（被騙，扣 cost）｜'risky'（沒損失但有風險）｜'avoided'（識破）
 *     cost：fallen 才需要；現金＋活存不夠時，最多扣到你有的錢
 *     effects：{ mood, energy, academics }；result：結果文字
 *   flag／action：結果後顯示的「詐騙警訊」與「正確做法」
 */
const FRAUD_EVENTS = [
  { id: 'fe_invest', topic: 'fraud_inv', name: '投資群組邀請', icon: '📈',
    trigger: { minWeek: 2, weight: 8, cooldownWeeks: 8 },
    text: 'LINE 跳出陌生人邀請，把你拉進「飆股學院」群組。老師說：「今天內入金 8,000 元，下週保證翻倍，名額只剩 3 位！」',
    choices: [
      { label: '加入入金', desc: '先匯 8,000 試試', outcome: 'fallen', cost: 8000, effects: { mood: -12 },
        result: '錢匯出去後，App 顯示獲利 40%。你想提領，客服卻說要先繳 20% 保證金。再追問，群組就解散、帳號被封鎖了。' },
      { label: '私訊老師', desc: '多問一點內幕', outcome: 'risky', effects: { mood: -3 },
        result: '老師一直傳「內部資料」和倒數計時，催你今天就入金。你這次沒匯款，但已經被盯上，之後還會一直收到邀請。' },
      { label: '查證退出', desc: '查官網、退群組', outcome: 'avoided', effects: { mood: 3 },
        result: '你到金管會官網查不到這家業者，就退出群組並封鎖，還向 165 通報了這個帳號。' }
    ],
    flag: '保證獲利、內部名額、限時入金，而且是陌生人拉你進群組。',
    action: '不匯款、不下載 App；用官方名單查證業者，已匯款立刻打 165。' },

  { id: 'fe_cs', topic: 'fraud_cs', name: '客服來電', icon: '📞',
    trigger: { minWeek: 2, weight: 8, cooldownWeeks: 8 },
    text: '有人來電，自稱你昨天下單的購物平台客服：「訂單被誤設成 12 期分期，每月扣 2,980 元，要立刻到 ATM 解除！」對方連你的收件地址都說得出來。',
    choices: [
      { label: '去 ATM', desc: '照指示操作解除', outcome: 'fallen', cost: 9000, effects: { mood: -15 },
        result: '你在 ATM 照著「專員」的指示輸入帳號與金額，才發現那是轉帳。對方立刻掛斷電話，錢已經進了陌生帳戶。' },
      { label: '聽完再說', desc: '加對方 LINE 問詳細', outcome: 'risky', effects: { mood: -4 },
        result: '對方一直催你「現在就處理」，還傳來假的客服證件。你越聽越不對勁，沒有操作就掛了電話，但差一點就被說服。' },
      { label: '掛斷查證', desc: '自己查訂單與客服', outcome: 'avoided', effects: { mood: 3 },
        result: '你掛斷電話，登入購物 App 查訂單，確認是一次付清、沒有分期。撥 165 確認這是典型的詐騙後，你安心多了。' }
    ],
    flag: '知道你的訂單、轉接「銀行」，還要你去 ATM 或網銀操作。',
    action: 'ATM 沒有解除分期功能；掛斷後自行撥官方客服或 165 查證。' },

  { id: 'fe_ticket', topic: 'fraud_shop', name: '搶演唱會門票', icon: '🎫',
    trigger: { minWeek: 2, weight: 8, cooldownWeeks: 8 },
    text: '你喜歡的歌手要開演唱會，票早就賣完了。社團有人釋出一張，原價 3,800 的票只要 2,500。賣家說：「很多人在問，先匯款我馬上傳電子票！」',
    choices: [
      { label: '先匯款', desc: '怕被別人搶走', outcome: 'fallen', cost: 2500, effects: { mood: -10 },
        result: '匯款後賣家傳來一張模糊的票面截圖，再問就已讀不回，最後直接封鎖你。' },
      { label: '要看截圖', desc: '請他多傳票面照', outcome: 'risky', effects: { mood: -2 },
        result: '賣家馬上傳來幾張票面照，你更放心了——但票面照片能重複盜用，根本不能證明什麼。這次沒付款，是因為猶豫太久，賣家轉頭找別人了。' },
      { label: '官方轉讓', desc: '只走官方售票平台', outcome: 'avoided', effects: { mood: 2 },
        result: '你說只接受官方售票平台的轉讓機制，賣家馬上說「不方便」就消失了。' }
    ],
    flag: '價格低於行情、催你先匯款，還只用截圖證明票是真的。',
    action: '使用官方轉讓／退票機制，或面交驗票後再付款。' },

  { id: 'fe_date', topic: 'fraud_date', name: '網友急需周轉', icon: '💘',
    trigger: { minWeek: 3, weight: 6, cooldownWeeks: 10 },
    text: '聊了三週的「外派工程師」Kevin 傳訊：「我的專案款卡在海關，要先周轉 12,000，拜託你先幫我，下週一定還你。」你們從來沒有見過面。',
    choices: [
      { label: '借他錢', desc: '先借 6,000 幫忙', outcome: 'fallen', cost: 6000, effects: { mood: -15 },
        result: '錢匯出去後，他說「海關還要罰款」，要你再匯一筆。你起疑時，他已經把你封鎖了。' },
      { label: '已讀不回', desc: '先不回，心裡掙扎', outcome: 'risky', effects: { mood: -4 },
        result: '你沒有回覆，也沒有查證。對方接著傳來一長串感人的訊息，連續好幾天噓寒問暖——這種拉鋸，本身就是話術的一部分。' },
      { label: '要求視訊', desc: '先看到真人再說', outcome: 'avoided', effects: { mood: 2 },
        result: '你要求立刻視訊，他一直推託說「訊號不好」。你以圖搜圖，發現他的照片是盜用的，立刻封鎖並檢舉。' }
    ],
    flag: '從沒見過面、不能視訊，卻很快談到錢、投資或「週轉」。',
    action: '要求視訊並查證照片；不借錢、不投資、不代為轉帳給網友。' },

  { id: 'fe_sms', topic: 'fraud_sms', name: '電信費逾期簡訊', icon: '✉️',
    trigger: { minWeek: 2, weight: 8, cooldownWeeks: 8 },
    text: '手機收到簡訊：「【電信公司】您的帳單逾期，今日 18:00 前未繳將停話，請點連結繳費 1,860 元。」連結網址看起來有點奇怪。',
    choices: [
      { label: '點連結繳', desc: '登入網銀繳費', outcome: 'fallen', cost: 4800, effects: { mood: -12 },
        result: '你在假網站輸入了網銀帳密與簡訊驗證碼。幾分鐘後，帳戶被轉走了一筆錢。' },
      { label: '回撥簡訊號', desc: '打簡訊裡的客服', outcome: 'risky', effects: { mood: -3 },
        result: '接電話的「客服」很專業，開口就要你的身分證字號與卡號。你起疑掛斷，沒有損失，但姓名和手機已經洩漏了。' },
      { label: '自己查帳單', desc: '開官方 App 確認', outcome: 'avoided', effects: { mood: 3 },
        result: '你打開電信公司的官方 App，帳單早就繳清了。你直接刪除簡訊，還向 165 回報這個號碼。' }
    ],
    flag: '短網址、「今日內」逾期罰款，還要你登入網銀或輸入驗證碼。',
    action: '不點連結；用官方 App 或自己輸入的網址查詢，驗證碼絕不外流。' },

  { id: 'fe_rent', topic: 'fraud_rent', name: '便宜套房訂金', icon: '🏠',
    trigger: { minWeek: 2, weight: 8, cooldownWeeks: 8 },
    text: '租屋社團看到學校旁邊的雅房，月租 4,500，比行情便宜一大截。「房東」說：「我人在國外，先匯 4,500 訂金保留，代管人再帶你看。」',
    choices: [
      { label: '先匯訂金', desc: '怕被別人租走', outcome: 'fallen', cost: 4500, effects: { mood: -12 },
        result: '匯款後「代管人」始終沒有出現，訊息已讀不回，最後整個帳號都消失了。' },
      { label: '傳身分證', desc: '證明自己是學生', outcome: 'risky', effects: { mood: -3 },
        result: '你傳了身分證正反面。這次沒付錢，但個資已在對方手上，可能被拿去冒辦門號或貸款。' },
      { label: '實地看房', desc: '堅持看房、簽約', outcome: 'avoided', effects: { mood: 3 },
        result: '你堅持要實地看房並簽約後再付款，「房東」一直找藉口，最後不再回覆。你保住了訂金。' }
    ],
    flag: '租金低於行情、房東在國外，還沒看房就要訂金和證件。',
    action: '實地看房、核對屋主與權狀，簽約後匯到屋主本人帳戶。' }
];

/* =====================================================================
 * 小工具
 * ===================================================================== */
const fraudMoney = (n) => '$' + UI.fmt(n);

/** 防詐中心進度：player.progress.fraud */
function fraudProg() {
  const pr = player.progress;
  if (!pr.fraud) pr.fraud = { topics: {}, cooldowns: {}, lastWeek: 0, fired: 0 };
  return pr.fraud;
}
function fraudTopicProg(id) {
  const f = fraudProg();
  if (!f.topics[id]) f.topics[id] = { pages: FRAUD_PAGES.map(() => false), learned: false, needReview: false, attempts: 0, passes: 0 };
  return f.topics[id];
}
/** 詐騙事件統計：player.stats.fraud（期末回饋用；舊欄位 fraudLoss／fraudFallen／fraudAvoided 也會同步更新） */
function fraudStats() {
  const s = player.stats;
  if (!s.fraud) s.fraud = { events: 0, fallen: 0, avoided: 0, risky: 0, loss: 0, reported: 0, recovered: 0, byTopic: {} };
  return s.fraud;
}

const _fraudPoolCache = {};
/** 題池：QUESTIONS（set 相同或指定 id）＋ FRAUD_QUESTIONS（set 相同），依 id 去重 */
function fraudPool(t) {
  if (_fraudPoolCache[t.id]) return _fraudPoolCache[t.id];
  const seen = {}, out = [];
  const add = (arr, pred) => { for (const q of (arr || [])) if (q && !seen[q.id] && pred(q)) { seen[q.id] = 1; out.push(q); } };
  if (typeof QUESTIONS !== 'undefined') add(QUESTIONS, (q) => q.set === t.id || (t.ids || []).indexOf(q.id) >= 0);
  if (typeof FRAUD_QUESTIONS !== 'undefined') add(FRAUD_QUESTIONS, (q) => q.set === t.id);
  if (out.length) _fraudPoolCache[t.id] = out;
  return out;
}
function fraudSet(t) {
  const s = (typeof QUIZ_SETS !== 'undefined') ? QUIZ_SETS.find((x) => x.id === t.id) : null;
  return s || { id: t.id, title: t.quizTitle || (t.name + '挑戰'), pick: 5, passCorrect: 5, reward: CONFIG.HARD.QUIZ_REWARD };
}
function fraudChallengeCost() {
  const a = CONFIG.ACTIONS.quiz;
  if (player.ap < a.ap) return { ok: false, reason: 'AP 不夠了' };
  const left = CONFIG.CLOCK.DAY_LENGTH_MIN - (player.clock ? player.clock.elapsed : 0);
  if (left < a.hours * 60) return { ok: false, reason: '今天只剩 ' + (Math.max(0, left) / 60).toFixed(1) + ' 小時' };
  if (player.energy < -a.energy) return { ok: false, reason: '體力不足（需要 ' + (-a.energy) + '）' };
  return { ok: true, reason: '' };
}
function fraudAdvance(h) { if (h > 0 && typeof Clock !== 'undefined' && Clock.advance) Clock.advance(Math.round(h * 60)); }

/* =====================================================================
 * FraudCenter — 隨機詐騙事件（給 events.js 呼叫）
 * ===================================================================== */
const FraudCenter = {
  _installed: false,

  chance() { return FRAUD_RULES.eventChance; },
  def(id) { return FRAUD_EVENTS.find((e) => e.id === id) || null; },
  avail() { return player.money + player.savings.balance; },

  eligible(ev) {
    const T = ev.trigger || {}, P = fraudProg(), W = player.week, last = P.cooldowns[ev.id];
    if (T.minWeek && W < T.minWeek) return false;
    if (T.cooldownWeeks && last !== undefined && W - last < T.cooldownWeeks) return false;
    return true;
  },

  _weighted(list) {
    if (!list.length) return null;
    const w = (e) => (e.trigger && e.trigger.weight !== undefined ? e.trigger.weight : 10);
    let r = Math.random() * list.reduce((a, e) => a + w(e), 0);
    for (const e of list) { r -= w(e); if (r < 0) return e; }
    return list[list.length - 1];
  },

  /**
   * 顯示一件詐騙事件。
   *   id 省略：依條件（週數、冷卻、間隔、玩家有沒有錢可騙）抽一件；
   *   opts.force：忽略機率以外的所有條件（測試用，DEBUG.fraud('fe_invest')）。
   * 有對話框開著、尚未完成開局設定、已破產時不會彈出。回傳 true＝已彈出。
   */
  fire(id, opts) {
    opts = opts || {};
    const force = !!opts.force;
    if (UI.hasModal()) return false;
    if (!force && (!player.progress.setupDone || player.progress.bankrupt)) return false;
    const P = fraudProg();
    let ev = null;
    if (id) {
      ev = this.def(id);
      if (!ev) { console.warn('[防詐] 找不到事件：', id); return false; }
      if (!force && !this.eligible(ev)) return false;
    } else {
      if (!force && P.lastWeek && player.week - P.lastWeek < FRAUD_RULES.minGapWeeks) return false;
      if (!force && this.avail() < FRAUD_RULES.minAvailToFire) return false;
      ev = this._weighted(FRAUD_EVENTS.filter((e) => this.eligible(e)));
    }
    if (!ev) return false;
    P.cooldowns[ev.id] = player.week;
    P.lastWeek = player.week;
    P.fired++;
    this._show(ev);
    return true;
  },

  _show(ev) {
    const choices = UI.shuffle(ev.choices);
    const lines = [ev.text, '', '💰 現金 ' + fraudMoney(player.money) + '｜活存 ' + fraudMoney(player.savings.balance), ''];
    for (const c of choices) lines.push('▸ ' + c.label + '：' + c.desc);
    UI.dialog({
      title: ev.name, icon: ev.icon, body: lines.join('\n'),
      buttons: choices.map((c) => ({ label: c.label, onClick: () => this._resolve(ev, c) }))
    });
  },

  /** 玩家做出選擇：扣款（若被騙）→ 效果 → 統計 → 結果、解析、（被騙時）報案三個對話框依序顯示 */
  _resolve(ev, c) {
    const F = fraudStats(), S = player.stats;
    let outcome = c.outcome, loss = 0, parts = null;
    const want = Math.round(c.cost || 0);
    if (outcome === 'fallen') {
      const r = Finance._take(want, ['money', 'savings']);          // 現金 → 活存
      loss = r.paid; parts = r.parts;
      if (loss > 0) { Finance._record(loss, 'fraud', 'other'); S.fraudLoss += loss; }
      else outcome = 'risky';                                          // 身上沒錢可騙
    }
    F.events++;
    F.byTopic[ev.topic] = (F.byTopic[ev.topic] || 0) + 1;
    if (outcome === 'fallen') { F.fallen++; F.loss += loss; S.fraudFallen++; }
    else if (outcome === 'avoided') { F.avoided++; S.fraudAvoided++; }
    else F.risky++;

    const eff = [], L = { mood: '心情', energy: '體力', academics: '學業' }, e = c.effects || {};
    for (const k of ['mood', 'energy', 'academics']) {
      if (e[k]) { const d = Player.add(k, e[k]); if (d) eff.push(L[k] + ' ' + fmtSigned(d)); }
    }

    const T = { fallen: { title: '被騙了', icon: '💸' }, avoided: { title: '識破詐騙', icon: '🛡️' }, risky: { title: '驚險過關', icon: '😅' } }[outcome];
    const lines = [c.result];
    if (outcome === 'fallen') {
      const src = [];
      if (parts.money) src.push('現金 ' + fraudMoney(parts.money));
      if (parts.savings) src.push('活存 ' + fraudMoney(parts.savings));
      lines.push('', '💸 被騙走 ' + fraudMoney(loss) + '（' + src.join('、') + '）');
      if (loss < want) lines.push('（對方要 ' + fraudMoney(want) + '，你只有這麼多）');
    } else if (c.outcome === 'fallen') {
      lines.push('', '（幸好你身上沒錢，這次沒有損失）');
    }
    if (eff.length) lines.push('📈 ' + eff.join('　'));
    UI.dialog({ title: ev.name + '・' + T.title, icon: T.icon, body: lines.join('\n') });
    UI.dialog({ title: '詐騙解析', icon: '📚', body: '🚩 詐騙警訊：' + ev.flag + '\n\n✅ 正確做法：' + ev.action });
    if (outcome === 'fallen') {
      UI.dialog({
        title: '要報案嗎？', icon: '📞',
        body: '你發現被騙了。越早通報，銀行越有機會協助攔阻款項。\n\n要立刻撥 165 並報案嗎？',
        buttons: [
          { label: '撥 165 報案', primary: true, onClick: () => this._report(loss) },
          { label: '算了', onClick: () => this._noReport() }
        ]
      });
    }
  },

  _report(loss) {
    const F = fraudStats(), rec = Math.floor(loss * FRAUD_RULES.recoverIfReported);
    F.reported++;
    Player.add('mood', FRAUD_RULES.reportMood);
    if (rec > 0) {
      Finance.earn(rec, 'fraudRecover');
      F.recovered += rec;
      UI.dialog({ title: '已通報', icon: '👮',
        body: '你立刻撥 165 並報案，銀行協助攔阻了部分款項，追回 ' + fraudMoney(rec) + '。\n\n（現實中不保證追得回來，所以最好的辦法還是預防。）' });
    } else UI.toast('已通報，保留好證據。', { type: 'good' });
  },

  _noReport() {
    Player.add('mood', FRAUD_RULES.noReportMood);
    UI.toast('沒有通報，就沒有機會攔阻款項（心情 ' + FRAUD_RULES.noReportMood + '）', { type: 'warn', ms: 3200 });
  },

  /** 期末回饋用的統計 */
  summary() {
    const F = fraudStats();
    return {
      events: F.events, fallen: F.fallen, avoided: F.avoided, risky: F.risky,
      loss: F.loss, reported: F.reported, recovered: F.recovered,
      quizPassed: FRAUD_TOPICS.filter((t) => player.progress.quizCleared[t.id]).length, topics: FRAUD_TOPICS.length
    };
  },

  /* ---------------- 開發檢查（CONFIG.DEV_TOOLS 時在開機後印在 Console） ---------------- */
  validate() {
    const errs = [], ids = {}, qs = (typeof FRAUD_QUESTIONS !== 'undefined') ? FRAUD_QUESTIONS : [];
    for (const q of qs) {
      if (ids[q.id]) errs.push('題目 id 重複：' + q.id);
      ids[q.id] = 1;
      if (!Array.isArray(q.options) || q.options.length !== 4) errs.push(q.id + '：選項不是 4 個');
      if (!(q.answer >= 0 && q.answer < 4)) errs.push(q.id + '：answer 不在 0–3');
      if (!q.question || !q.explanation) errs.push(q.id + '：缺少題目或解析');
      else if (q.explanation.indexOf('詐騙警訊') < 0 || q.explanation.indexOf('正確做法') < 0) errs.push(q.id + '：解析要同時有「詐騙警訊」與「正確做法」');
      if (!FRAUD_TOPICS.some((t) => t.id === q.set)) errs.push(q.id + '：set 不是防詐主題（' + q.set + '）');
    }
    for (const t of FRAUD_TOPICS) {
      if (!fraudPool(t).length) errs.push(t.id + '：沒有題目');
      if (t.chat.length > 7) errs.push(t.id + '：案例對話超過 7 段，版面可能放不下');
      if (t.steps.length < 3 || t.flags.length < 3 || t.acts.length < 3) errs.push(t.id + '：教學內容太少');
    }
    const eids = {};
    for (const ev of FRAUD_EVENTS) {
      if (eids[ev.id]) errs.push('事件 id 重複：' + ev.id);
      eids[ev.id] = 1;
      if (!FRAUD_TOPICS.some((t) => t.id === ev.topic)) errs.push(ev.id + '：topic 不存在');
      if (!ev.flag || !ev.action) errs.push(ev.id + '：缺少 flag 或 action');
      if (!Array.isArray(ev.choices) || ev.choices.length < 2 || ev.choices.length > 3) errs.push(ev.id + '：選項要 2–3 個');
      let hasSafe = false;
      for (const c of (ev.choices || [])) {
        if (['fallen', 'risky', 'avoided'].indexOf(c.outcome) < 0) errs.push(ev.id + '：outcome 不合法（' + c.outcome + '）');
        if (c.outcome === 'fallen' && !(c.cost > 0)) errs.push(ev.id + '：fallen 的選項要有 cost');
        if (c.outcome === 'avoided') hasSafe = true;
        if (!c.label || !c.result) errs.push(ev.id + '：選項缺少 label 或 result');
        if (c.label && Array.from(c.label).length > 6) errs.push(ev.id + '：按鈕字太長（' + c.label + '）');
      }
      if (!hasSafe) errs.push(ev.id + '：沒有可以識破詐騙的選項');
    }
    console.info('[防詐] ' + FRAUD_TOPICS.length + ' 個主題（題庫 ' + FRAUD_TOPICS.map((t) => fraudPool(t).length).join('／') + ' 題），詐騙事件 ' + FRAUD_EVENTS.length + ' 件');
    if (errs.length) console.error('[防詐] 發現問題：\n' + errs.join('\n'));
    return errs.length === 0;
  },

  install() {
    if (this._installed) return;
    this._installed = true;
    if (typeof DEBUG !== 'undefined') {
      DEBUG.fraud = (id) => FraudCenter.fire(id || null, { force: true });   // DEBUG.fraud('fe_invest')
      DEBUG.fraudList = () => FRAUD_EVENTS.map((e) => e.id);
      DEBUG.fraudStats = () => JSON.parse(JSON.stringify(fraudStats()));
    }
    if (CONFIG.DEV_TOOLS) this.validate();
  }
};

/* =====================================================================
 * antifraud — 防詐中心場景（hall：主題清單；lesson：三頁教學）
 * ===================================================================== */
const AntifraudScene = {
  hud: true, clockActive: true,

  onEnter(params) {
    params = params || {};
    this.mode = 'hall';
    this.topic = null;
    this.page = 0;
    this._buildHall();
    if (params.lesson && FRAUD_TOPICS.some((t) => t.id === params.lesson)) this.openLesson(params.lesson);
    this._refresh();
    this._firstVisit();
  },

  _firstVisit() {
    const tips = player.progress.tips;
    if (tips.fraudFirstVisit) return;
    tips.fraudFirstVisit = true;
    const reward = fraudMoney(CONFIG.HARD.QUIZ_REWARD);
    UI.dialog({
      title: '歡迎來到防詐中心', icon: '🛡️',
      body: '📖 六個常見的詐騙主題：先看教學（案例、詐騙警訊、正確做法），再挑戰情境題。\n🎯 每個主題五題全對可得獎金 ' + reward + '，只能領一次；答錯不扣錢，但要重看教學。\n⚠ 遊戲中也會隨機遇到詐騙事件，你的選擇會決定會不會被騙走錢。\n📞 不確定時，先撥 165 反詐騙諮詢專線。'
    });
  },

  /* ---------------- 建立按鈕 ---------------- */
  _buildHall() {
    this.back = UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 理財鎮', style: 'secondary', size: 14, onClick: () => changeScene('financeTown') });
    push(); textStyle(NORMAL); textSize(13);
    this.cards = FRAUD_TOPICS.map((t, i) => {
      const x = 24 + (i % 3) * 310, y = 112 + Math.floor(i / 3) * 206;
      const learn = UI.button({ x: x + 14, y: y + 156, w: 124, h: 30, size: 14, label: '📖 進入教學', onClick: () => this.openLesson(t.id) });
      const chal = UI.button({ x: x + 154, y: y + 156, w: 124, h: 30, size: 14, label: '📝 挑戰', style: 'secondary',
        enabled: () => this.challengeCheck(t).ok, onClick: () => this.askChallenge(t) });
      return { t, x, y, learn, chal, descLines: UI.wrap(t.desc, 264).slice(0, 2) };
    });
    pop();
    this.hallUI = [this.back];
    for (const c of this.cards) this.hallUI.push(c.learn, c.chal);
  },

  _refresh() { this.active = this.mode === 'lesson' ? this.lessonUI : this.hallUI; },

  /* ---------------- 能不能挑戰 ---------------- */
  challengeCheck(t) {
    const tp = fraudTopicProg(t.id);
    if (!fraudPool(t).length) return { ok: false, reason: '這個主題還沒有題目' };
    const n = tp.pages.filter(Boolean).length;
    if (n < FRAUD_PAGES.length) return { ok: false, reason: '先把教學 ' + FRAUD_PAGES.length + ' 頁都看完（' + n + '/' + FRAUD_PAGES.length + '）' };
    return fraudChallengeCost();
  },

  /* ---------------- 教學頁 ---------------- */
  openLesson(id) {
    const t = FRAUD_TOPICS.find((x) => x.id === id);
    if (!t) return;
    this.mode = 'lesson';
    this.topic = t;
    this.page = 0;
    this._layoutLesson(t);
    this._buildLessonUI();
    this._refresh();
    this._viewPage(0);
  },

  closeLesson() {
    this.mode = 'hall';
    this.topic = null;
    this._refresh();
  },

  gotoPage(i) {
    this.page = Math.max(0, Math.min(FRAUD_PAGES.length - 1, i));
    this._viewPage(this.page);
  },

  _viewPage(i) {
    const tp = fraudTopicProg(this.topic.id);
    tp.pages[i] = true;
    if (!tp.learned && tp.pages.every(Boolean)) {
      tp.learned = true;
      UI.toast('✔ 教學看完了，可以挑戰了！', { type: 'good' });
    }
  },

  /** 文字折行與位置在這裡一次算好，draw 不再計算 */
  _layoutLesson(t) {
    push();
    textStyle(NORMAL);
    // 案例對話
    textSize(13);
    let y = 150;
    this.bubbles = t.chat.map((m) => {
      const lines = UI.wrap(m.t, m.w === 'sys' ? 400 : 300);
      let w = 0;
      for (const l of lines) w = Math.max(w, textWidth(l));
      const b = { who: m.w, lines, w: Math.ceil(w) + 24, h: lines.length * 18 + 12, y };
      y += b.h + 7;
      return b;
    });
    this.chatEnd = y;
    // 手法拆解
    textSize(14);
    let sy = 158;
    this.stepBlocks = t.steps.map((s) => {
      const lines = UI.wrap(s, 312), b = { lines, y: sy, h: Math.max(24, lines.length * 20) };
      sy += b.h + 14;
      return b;
    });
    this.stepEnd = sy;
    // 詐騙警訊
    textSize(13);
    this.flagBlocks = t.flags.slice(0, 6).map((f) => ({ title: f.t, lines: UI.wrap(f.d, 366).slice(0, 3) }));
    // 正確做法
    textSize(14);
    let ay = 158;
    this.actBlocks = t.acts.slice(0, 6).map((s) => {
      const lines = UI.wrap(s, 470), b = { lines, y: ay, h: Math.max(24, lines.length * 20) };
      ay += b.h + 14;
      return b;
    });
    this.actEnd = ay;
    // 求助管道與被騙後
    textSize(13);
    let ry = 158;
    const help = FRAUD_COMMON.help.concat(t.extraHelp ? [t.extraHelp] : []);
    this.helpBlocks = help.map((s) => { const lines = UI.wrap(s, 312), b = { lines, y: ry }; ry += lines.length * 18 + 6; return b; });
    this.fallHdrY = ry + 14;
    ry = this.fallHdrY + 26;
    this.fallBlocks = FRAUD_COMMON.fallen.map((s) => { const lines = UI.wrap(s, 312), b = { lines, y: ry }; ry += lines.length * 18 + 6; return b; });
    this.rightEnd = ry;
    pop();
    if (this.chatEnd > 520 || this.stepEnd > 520 || this.actEnd > 520 || this.rightEnd > 470) {
      console.warn('[防詐] ' + t.id + ' 的教學內容可能超出版面（對話 ' + this.chatEnd + '／拆解 ' + this.stepEnd + '／做法 ' + this.actEnd + '／右欄 ' + this.rightEnd + '）');
    }
  },

  _buildLessonUI() {
    const t = this.topic, list = [];
    list.push(UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 防詐中心', style: 'secondary', size: 14, onClick: () => this.closeLesson() }));
    this.pageBtns = FRAUD_PAGES.map((p, i) => {
      const b = UI.button({ x: 564 + i * 126, y: 66, w: 120, h: 32, size: 14, label: p.label, style: 'secondary', onClick: () => this.gotoPage(i) });
      list.push(b);
      return b;
    });
    this.prevBtn = UI.button({ x: 24, y: 540, w: 110, h: 40, size: 15, label: '◀ 上一頁', style: 'secondary',
      enabled: () => this.page > 0, onClick: () => this.gotoPage(this.page - 1) });
    this.nextBtn = UI.button({ x: 144, y: 540, w: 110, h: 40, size: 15, label: '下一頁 ▶', style: 'secondary',
      enabled: () => this.page < FRAUD_PAGES.length - 1, onClick: () => this.gotoPage(this.page + 1) });
    this.lessonChal = UI.button({ x: 636, y: 540, w: 300, h: 40, size: 15, label: '',
      enabled: () => this.challengeCheck(t).ok, onClick: () => this.askChallenge(t) });
    list.push(this.prevBtn, this.nextBtn, this.lessonChal);
    this.lessonUI = list;
  },

  /* ---------------- 挑戰 ---------------- */
  askChallenge(t) {
    if (UI.hasModal()) return;
    const c = this.challengeCheck(t), a = CONFIG.ACTIONS.quiz;
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const set = fraudSet(t), pool = fraudPool(t), pick = Math.min(set.pick || 5, pool.length);
    const rewarded = !!player.progress.quizCleared[t.id];
    UI.confirm({
      title: set.title, icon: '📝', okLabel: '開始挑戰', cancelLabel: '再看一下',
      body: '共 ' + pick + ' 題情境題，要全部答對才算過關。\n' +
        (rewarded ? '這個主題的獎金已經領過，這次當作練習（沒有獎金）。' : '過關可得獎金 ' + fraudMoney(set.reward) + '（每個主題只能領一次）。') +
        '\n答錯不會扣錢，但要把教學重新看完才能再挑戰。\n\n本次挑戰花費：' + a.ap + ' AP・' + a.hours + ' 小時・體力 ' + a.energy + '（中途放棄也會花掉）。',
      onOk: () => this.startChallenge(t)
    });
  },

  startChallenge(t) {
    const c = this.challengeCheck(t), a = CONFIG.ACTIONS.quiz;
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const set = fraudSet(t), pool = fraudPool(t), pick = Math.min(set.pick || 5, pool.length);
    const rewarded = !!player.progress.quizCleared[t.id];
    Player.spendAp(a.ap);
    Player.add('energy', a.energy);
    fraudAdvance(a.hours);
    player.stats.quizAttempts++;
    fraudTopicProg(t.id).attempts++;
    UI.quiz({
      title: set.title, questions: pool, pick, passCorrect: pick, reward: rewarded ? 0 : set.reward,
      onFinish: (r) => this._quizDone(t, pool, rewarded, set, r)
    });
  },

  _quizDone(t, pool, rewarded, set, r) {
    const tp = fraudTopicProg(t.id), pr = player.progress;
    if (r.aborted) { UI.toast('已放棄挑戰（AP 與時間已經花掉了）', { type: 'warn', ms: 2800 }); return; }
    if (r.passed) {
      tp.passes++;
      tp.needReview = false;
      player.stats.quizPassed++;
      if (!rewarded && r.reward > 0 && !pr.quizCleared[t.id]) {
        pr.quizCleared[t.id] = true;
        Finance.earn(r.reward, 'quiz');
        UI.dialog({ title: '防詐達人', icon: '🎉',
          body: '全部答對！獎金 ' + fraudMoney(r.reward) + ' 已入帳。\n這個主題的獎金只能領一次，之後還是可以練習。' });
      } else UI.toast('練習全對！這個主題的獎金已經領過了', { type: 'good', ms: 2800 });
      return;
    }
    // 答錯：要把教學 3 頁重新看完才能再挑戰
    tp.needReview = true;
    tp.learned = false;
    tp.pages = FRAUD_PAGES.map(() => false);
    const tags = [];
    for (const a of r.answers) {
      if (a.correct) continue;
      const q = pool.find((x) => x.id === a.id);
      if (q) for (const g of (q.tags || [])) if (tags.indexOf(g) < 0) tags.push(g);
    }
    UI.dialog({
      title: '還差一點', icon: '📖',
      body: '答對 ' + r.correct + ' / ' + r.total + ' 題。這次沒有獎金，但也不會扣錢。\n' + (tags.length ? '建議複習：' + tags.slice(0, 5).join('、') + '\n' : '') +
        '\n請把教學 ' + FRAUD_PAGES.length + ' 頁重新看完，就能再挑戰。',
      buttons: [{ label: '重看教學', primary: true, onClick: () => this.openLesson(t.id) }]
    });
  },

  /* ---------------- update ---------------- */
  update() {
    if (this.mode === 'lesson') {
      const t = this.topic, tp = fraudTopicProg(t.id), set = fraudSet(t);
      this.pageBtns.forEach((b, i) => { b.style = i === this.page ? 'primary' : 'secondary'; b.label = FRAUD_PAGES[i].label + (tp.pages[i] ? ' ✓' : ''); });
      this.lessonChal.label = player.progress.quizCleared[t.id] ? '📝 練習挑戰（獎金已領）' : '📝 挑戰：全對得 ' + fraudMoney(set.reward);
      this.lessonChal.tip = this.challengeCheck(t).reason;
      return;
    }
    for (const c of this.cards) c.chal.tip = this.challengeCheck(c.t).reason;
  },

  /* ---------------- draw ---------------- */
  draw() {
    if (this.mode === 'lesson') this._drawLesson(); else this._drawHall();
    UI.drawAll(this.active);
  },

  _header(title, sub) {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
    push();
    noStroke(); fill('#b5532f'); rect(0, CONFIG.HUD_H, W, 6);
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text(title, 170, 82);
    if (sub) { textStyle(NORMAL); textSize(13); fill(C.textMuted); textAlign(RIGHT, CENTER); text(sub, W - 24, 82); }
    pop();
  },

  _drawHall() {
    const C = CONFIG.COLORS;
    background('#f6ece8');
    this._header('🛡️ 防詐中心', '看教學 → 挑戰情境題・不確定就撥 165 反詐騙諮詢專線');
    for (const c of this.cards) {
      const t = c.t, tp = fraudTopicProg(t.id), cleared = !!player.progress.quizCleared[t.id], set = fraudSet(t);
      UI.card(c.x, c.y, 292, 196, 12);
      push();
      noStroke();
      fill(cleared ? '#e3f6ea' : '#fdeeea'); rect(c.x + 14, c.y + 14, 44, 44, 10);
      textAlign(CENTER, CENTER); textSize(28); fill(C.text); text(t.icon, c.x + 36, c.y + 37);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(17); fill(C.text); text(t.name, c.x + 68, c.y + 28);
      textStyle(NORMAL); textSize(12); fill(C.textMuted); text(t.tag, c.x + 68, c.y + 48);
      textSize(13); fill('#46556a'); textAlign(LEFT, TOP);
      c.descLines.forEach((l, i) => text(l, c.x + 14, c.y + 68 + i * 18));
      const n = tp.pages.filter(Boolean).length, all = n === FRAUD_PAGES.length;
      textAlign(LEFT, CENTER); textSize(13);
      fill(all ? C.good : C.textMuted); text(all ? '✅ 已學習' : '📖 教學 ' + n + '/' + FRAUD_PAGES.length + ' 頁', c.x + 14, c.y + 112);
      textAlign(RIGHT, CENTER); textSize(12); fill(C.textMuted);
      text('挑戰 ' + tp.attempts + ' 次・通過 ' + tp.passes + ' 次', c.x + 278, c.y + 112);
      textAlign(LEFT, CENTER); textSize(13); fill(cleared ? C.good : '#b36b00');
      text(cleared ? '🏆 獎金 ' + fraudMoney(set.reward) + ' 已領取' : '🎯 全對得 ' + fraudMoney(set.reward) + '（只能領一次）', c.x + 14, c.y + 132);
      if (tp.needReview) { textSize(12); fill(C.danger); text('⚠ 上次答錯，請把教學重新看完', c.x + 14, c.y + 146); }
      pop();
    }
    // 防詐紀錄
    const F = fraudStats(), sm = FraudCenter.summary();
    const got = FRAUD_TOPICS.filter((t) => player.progress.quizCleared[t.id]).reduce((a, t) => a + fraudSet(t).reward, 0);
    UI.card(24, 526, 912, 54, 12);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14); fill(C.text); text('🛡️ 我的防詐紀錄', 44, 553);
    textStyle(NORMAL); textSize(13); fill('#46556a');
    text('詐騙事件 ' + F.events + ' 次　識破 ' + F.avoided + '　驚險 ' + F.risky + '　被騙 ' + F.fallen + ' 次（損失 ' + fraudMoney(F.loss) + '）　通過挑戰 ' + sm.quizPassed + '/' + sm.topics + '　獎金累計 ' + fraudMoney(got), 190, 553);
    pop();
  },

  _drawLesson() {
    const C = CONFIG.COLORS, t = this.topic, tp = fraudTopicProg(t.id), a = CONFIG.ACTIONS.quiz;
    background('#f3efe9');
    this._header(t.icon + ' ' + t.name, null);
    const pid = FRAUD_PAGES[this.page].id;
    if (pid === 'case') this._drawCase(); else if (pid === 'flags') this._drawFlags(); else this._drawAct();
    // 底部列
    const n = tp.pages.filter(Boolean).length;
    push();
    textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(12);
    fill(tp.needReview && n < FRAUD_PAGES.length ? C.danger : (n === FRAUD_PAGES.length ? C.good : C.textMuted));
    text(tp.needReview && n < FRAUD_PAGES.length ? '⚠ 上次答錯，請把 3 頁重新看完' : '教學進度 ' + n + '/' + FRAUD_PAGES.length + ' 頁（看完才能挑戰）', 272, 553);
    fill(C.textMuted);
    text('挑戰花費 ' + a.ap + ' AP・' + a.hours + ' 小時・體力 ' + a.energy, 272, 571);
    pop();
  },

  _drawCase() {
    const C = CONFIG.COLORS;
    UI.card(24, 112, 520, 414, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text('📱 ' + this.topic.chatTitle, 44, 132); pop();
    for (const b of this.bubbles) {
      push();
      noStroke(); textSize(13); textStyle(NORMAL);
      if (b.who === 'sys') {
        const cx = 284;
        fill('#e9edf3'); rect(cx - b.w / 2, b.y, b.w, b.h, 10);
        fill('#6b7685'); textAlign(CENTER, TOP);
        b.lines.forEach((l, i) => text(l, cx, b.y + 6 + i * 18));
      } else if (b.who === 'me') {
        const bx = 524 - b.w;
        fill('#b9ecc8'); rect(bx, b.y, b.w, b.h, 12);
        fill(C.text); textAlign(LEFT, TOP);
        b.lines.forEach((l, i) => text(l, bx + 12, b.y + 6 + i * 18));
      } else {
        fill('#dfe6f0'); circle(60, b.y + 16, 28);
        textAlign(CENTER, CENTER); textSize(15); fill(C.text); text('👤', 60, b.y + 16);
        textSize(13);
        stroke('#d5dce6'); strokeWeight(1); fill('#f6f8fb'); rect(82, b.y, b.w, b.h, 12);
        noStroke(); fill(C.text); textAlign(LEFT, TOP);
        b.lines.forEach((l, i) => text(l, 94, b.y + 6 + i * 18));
      }
      pop();
    }
    UI.card(556, 112, 380, 414, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text('🔍 詐騙手法拆解', 576, 132); pop();
    this.stepBlocks.forEach((b, i) => {
      push();
      noStroke(); fill('#b5532f'); circle(588, b.y + 10, 22);
      fill(255); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(12); text(i + 1, 588, b.y + 10);
      fill(C.text); textAlign(LEFT, TOP); textStyle(NORMAL); textSize(14);
      b.lines.forEach((l, k) => text(l, 608, b.y + 1 + k * 20));
      pop();
    });
  },

  _drawFlags() {
    const C = CONFIG.COLORS;
    UI.card(24, 112, 912, 414, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text('🚩 看到這些訊號，就要提高警覺', 44, 134); pop();
    this.flagBlocks.forEach((f, i) => {
      const x = 44 + (i % 2) * 446, y = 152 + Math.floor(i / 2) * 116, w = 430, h = 108;
      push();
      stroke('#f0c4bc'); strokeWeight(1.5); fill('#fdf2f0'); rect(x, y, w, h, 12);
      noStroke(); textAlign(CENTER, CENTER); textSize(22); fill(C.text); text('🚩', x + 24, y + 26);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill('#a12a22'); text(f.title, x + 46, y + 24);
      textStyle(NORMAL); textSize(13); fill('#46556a'); textAlign(LEFT, TOP);
      f.lines.forEach((l, k) => text(l, x + 46, y + 42 + k * 18));
      pop();
    });
  },

  _drawAct() {
    const C = CONFIG.COLORS;
    UI.card(24, 112, 540, 414, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text('✅ 遇到的時候，正確做法', 44, 134); pop();
    this.actBlocks.forEach((b, i) => {
      push();
      noStroke(); fill(C.good); circle(56, b.y + 10, 22);
      fill(255); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(12); text(i + 1, 56, b.y + 10);
      fill(C.text); textAlign(LEFT, TOP); textStyle(NORMAL); textSize(14);
      b.lines.forEach((l, k) => text(l, 78, b.y + 1 + k * 20));
      pop();
    });
    UI.card(576, 112, 360, 414, 14);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text('📞 求助管道', 596, 134);
    textStyle(NORMAL); textSize(13); fill('#46556a'); textAlign(LEFT, TOP);
    for (const b of this.helpBlocks) b.lines.forEach((l, k) => text((k === 0 ? '・' : '　') + l, 596, b.y + k * 18));
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.danger); text('💸 已經被騙了，先做這幾件事', 596, this.fallHdrY);
    textStyle(NORMAL); textSize(13); fill('#46556a'); textAlign(LEFT, TOP);
    for (const b of this.fallBlocks) b.lines.forEach((l, k) => text((k === 0 ? '・' : '　') + l, 596, b.y + k * 18));
    noStroke(); fill('#fff3dc'); rect(596, 478, 320, 34, 10);
    fill('#8a5a00'); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(14); text('口訣：先掛斷・再查證・才行動', 756, 495);
    pop();
  },

  mousePressed(x, y) { return UI.clickAll(this.active, x, y); }
};

/* =====================================================================
 * 與其他檔案的整合
 * ===================================================================== */
// 防卡死（SPEC 4.4）：只要還有沒領過的獎金、而且付得起挑戰的 AP／時間／體力，就算「還有行動可做」
Day.actionProviders.push(() =>
  fraudChallengeCost().ok && FRAUD_TOPICS.some((t) => !player.progress.quizCleared[t.id]));

// 理財鎮街景上，防詐中心不再顯示「建置中」
if (typeof FINANCE_TOWN_BUILDINGS !== 'undefined') {
  const fb = FINANCE_TOWN_BUILDINGS.find((b) => b.id === 'antifraud');
  if (fb) fb.desc = '案例教學、防詐挑戰與詐騙事件';
}

// 併入場景表：main.js 的 setup() 會統一註冊
Object.assign(MapScenes, { antifraud: AntifraudScene });

// 等所有 script 載入完（DOMContentLoaded）再裝 DEBUG 與題庫檢查，不受載入順序影響
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => FraudCenter.install());
else FraudCenter.install();
