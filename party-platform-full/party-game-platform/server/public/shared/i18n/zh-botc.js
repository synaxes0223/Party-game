// zh-botc.js
// Blood on the Clocktower (血染钟楼): host grimoire / setup screens, player
// role / night-choice / vote screens, and every BotC string the server sends
// (character ids, night-step candidate labels, info reveals, reminder
// tokens, win reasons, error messages). Terms follow the official Chinese
// edition and the shared glossary in zh-common.js (正义 / 邪恶, 镇民, 外来者,
// 爪牙, 恶魔, 说书人, 魔典).
i18n.add({
  // ---- characters: display labels ----
  Washerwoman: "洗衣妇",
  Librarian: "图书管理员",
  Investigator: "调查员",
  Chef: "厨师",
  Empath: "共情者",
  "Fortune Teller": "占卜师",
  Undertaker: "送葬者",
  Monk: "僧侣",
  Ravenkeeper: "守鸦人",
  Virgin: "贞洁者",
  Slayer: "猎手",
  Soldier: "士兵",
  Mayor: "镇长",
  Butler: "管家",
  Drunk: "酒鬼",
  Recluse: "隐士",
  Saint: "圣徒",
  Poisoner: "投毒者",
  Spy: "间谍",
  "Scarlet Woman": "红唇女郎",
  Baron: "男爵",
  Imp: "小恶魔",

  // ---- characters: raw ids (the server puts these inside sentences) ----
  washerwoman: "洗衣妇",
  librarian: "图书管理员",
  investigator: "调查员",
  chef: "厨师",
  empath: "共情者",
  fortuneTeller: "占卜师",
  monk: "僧侣",
  virgin: "贞洁者",
  slayer: "猎手",
  soldier: "士兵",
  butler: "管家",
  drunk: "酒鬼",
  saint: "圣徒",
  poisoner: "投毒者",
  baron: "男爵",
  imp: "小恶魔",
  "minion-info": "爪牙得知恶魔",
  "demon-info": "恶魔得知爪牙与伪装身份",

  // ---- teams (lower-case, as they appear in server errors) ----
  townsfolk: "镇民",
  outsider: "外来者",
  outsiders: "外来者",
  minion: "爪牙",
  minions: "爪牙",
  demon: "恶魔",
  "Minion(s)": "爪牙",

  // ---- game list ----
  "A human Storyteller runs a game of hidden roles, night information, and sequential day voting.":
    "由真人说书人主持的隐藏身份游戏：夜晚获取信息，白天依次投票。",

  // ---- host: setup screen (static HTML) ----
  "Set up Blood on the Clocktower": "设置血染钟楼",
  "players joined.": "名玩家已加入。",
  "Seat order (adjacency matters)": "座位顺序（相邻关系很重要）",
  "Deal Randomly": "随机发角色",
  "Or assign manually": "或手动分配",
  "Deal These Characters": "按以上分配发角色",

  // ---- host: setup screen (setup.js) ----
  "(unknown)": "（未知）",
  "No distribution entry for {count} players (need 5-15).": "没有 {count} 人的角色分配表（需要 5–15 人）。",
  "Expected for {count} players: {townsfolk} Townsfolk, {outsiders} Outsiders, {minions} Minion(s), {demon} Demon. (A Baron in play shifts this by +2 Outsiders/-2 Townsfolk -- this is only a suggestion; dealing never blocks on it.)":
    "{count} 人局建议配置：{townsfolk} 镇民、{outsiders} 外来者、{minions} 爪牙、{demon} 恶魔。（男爵在场时外来者 +2、镇民 -2——这只是建议，不会阻止发角色。）",
  "-- choose --": "-- 选择 --",
  "-- believes… --": "-- 自以为是… --",
  "Random deals support 5–12 players. Add a third Minion script to support 13+ players.":
    "随机发角色支持 5–12 人。需要加入第三个爪牙角色才能支持 13 人以上。",
  "Assign a character to every seat before dealing manually.": "手动发角色前，请为每个座位分配角色。",
  "Choose the Townsfolk the Drunk believes they are.": "请选择酒鬼自以为是的镇民角色。",

  // ---- host: grimoire screen (static HTML) ----
  "🙈 Cover": "🙈 遮挡",
  "Verbal (don't push to phone)": "口头告知（不推送到手机）",
  "Begin Night": "开始夜晚",
  nominates: "提名",
  Nominate: "提名",
  "Execute the nominator": "处决提名者",
  "Spare — run the vote": "放过——照常投票",
  "Spare — drop the nomination": "放过——取消这次提名",
  shoots: "射击",
  "Slayer Shot": "猎手开枪",
  "They die": "目标死亡",
  "Nothing happens": "无事发生",
  "Vote timer (s):": "投票计时（秒）：",
  Set: "设定",
  "Skip current voter": "跳过当前投票者",
  "Verbal mode (no phone prompts)": "口头模式（不向手机发送提示）",
  Execute: "处决",
  "Info log — what you've told each seat": "信息记录——你告诉过每个座位的信息",
  "Grimoire hidden.": "魔典已隐藏。",
  "Reveal Grimoire": "显示魔典",

  // ---- host: grimoire seat list (grimoire.js) ----
  "(none)": "（无）",
  "(believes {character})": "（自以为是{character}）",
  alive: "存活",
  "dead, dead vote used": "死亡，死者票已用",
  "dead, dead vote unused": "死亡，死者票未用",
  "Mark dead": "标记死亡",
  Revive: "复活",
  "Disable phone": "停用手机",
  "Enable phone": "启用手机",
  "Add reminder…": "添加提示标记…",
  custom: "自定义",
  "red-herring": "红鲱鱼（干扰项）",
  protected: "受保护",
  poisoned: "中毒",
  Add: "添加",
  "No information sent yet.": "尚未发送任何信息。",
  "Seat {n}": "{n} 号座位",
  "N{night}": "第{night}夜",

  // ---- host: night panel (night.js) ----
  "Minion learns the Demon": "爪牙得知恶魔",
  "Demon learns their Minion(s) and bluffs": "恶魔得知爪牙与伪装身份",
  "No info to send — Advance": "没有信息可发送——继续",
  "🎲 Pick a true one at random": "🎲 随机选一个真实信息",
  "✅ True": "✅ 真",
  "❌ False": "❌ 假",
  Send: "发送",
  "Submit 2 players": "提交 2 名玩家",
  "(dead)": "（已死亡）",
  "Night complete — waiting to move to day.": "夜晚结束——等待进入白天。",

  // ---- host: day panel (day.js) ----
  "{nominator} nominated {nominee} — {count} vote(s) so far.": "{nominator} 提名了 {nominee}——目前 {count} 票。",
  "voted yes": "投了赞成",
  passed: "未举手",
  "waiting…": "等待中…",
  "Cast: Yes": "代投：赞成",
  "Cast: No": "代投：反对",
  "Resolve Nomination": "结算提名",
  "{nominator} nominated the Virgin ({nominee}).": "{nominator} 提名了贞洁者（{nominee}）。",
  "{nominator} currently registers as a Townsfolk: {answer}.": "{nominator} 当前是否被视为镇民：{answer}。",
  "Trigger the Virgin?": "触发贞洁者能力？",
  YES: "是",
  no: "否",
  "{shooter} shot {target}.": "{shooter} 向 {target} 开枪。",
  "Target registers as the Demon: {answer}. Resolve:": "目标是否被视为恶魔：{answer}。结算：",
  "Nobody is currently on the block.": "目前没有人将被处决。",
  "{name} is on the block with {votes} votes.": "{name} 以 {votes} 票将被处决。",
  "🛡️ Good wins!": "🛡️ 正义阵营获胜！",
  "🗡️ Evil wins!": "🗡️ 邪恶阵营获胜！",

  // ---- player screens (static HTML) ----
  "🕯️ Your Role": "🕯️ 你的角色",
  "The Storyteller will call on you when it's your turn.": "轮到你时，说书人会叫你。",
  "Your Turn": "轮到你了",
  "Time to Vote": "投票时间",
  "✅ Yes": "✅ 赞成",
  "❌ No": "❌ 反对",
  "Waiting for the host to return to the lobby…": "等待主持人返回大厅…",

  // ---- player: role card (roleAndInfo.js) ----
  "🗡️ Evil": "🗡️ 邪恶",
  "🛡️ Good": "🛡️ 正义",
  "You start knowing that 1 of 2 players is a particular Townsfolk.": "开局时，你会得知两名玩家之一是某个特定的镇民。",
  "Each night, you learn how many of your 2 alive neighbours are evil.": "每个夜晚，你会得知与你相邻的两名存活玩家中有几名是邪恶的。",
  "You are safe from the Demon's kill.": "恶魔无法杀死你。",
  "You start knowing how many pairs of evil players sit next to each other.": "开局时，你会得知有多少对邪恶玩家相邻而坐。",
  "You start knowing that 1 of 2 players is a particular Minion.": "开局时，你会得知两名玩家之一是某个特定的爪牙。",
  "You start knowing that 1 of 2 players is a particular Outsider (or that none are in play).":
    "开局时，你会得知两名玩家之一是某个特定的外来者（或得知场上没有外来者）。",
  "Each night except the first, choose a player (not yourself): they are safe from the Demon tonight.":
    "除首夜外的每个夜晚，选择一名玩家（不能是你自己）：今晚恶魔无法杀死他。",
  "Each night, choose 2 players: you learn if either registers as the Demon. One good player may register falsely to you.":
    "每个夜晚，选择两名玩家：你会得知其中是否有人是恶魔。会有一名正义玩家在你看来被误认为恶魔。",
  "The first time you are nominated, if the nominator is a Townsfolk, they die instead of you.":
    "你第一次被提名时，如果提名者是镇民，他会代替你立即死亡。",
  "Once per game, during the day, publicly name a player. If they are the Demon, they die.":
    "每局游戏限一次，在白天公开选择一名玩家：如果他是恶魔，他就会死亡。",
  "Each night, choose a player (not yourself). Tomorrow, you may only vote if they are voting too.":
    "每个夜晚，选择一名玩家（不能是你自己）作为主人。明天白天，只有他投票时你才能投票。",
  "You think you are a Townsfolk, but you are the Drunk. Your ability does nothing and your information may be wrong.":
    "你以为自己是镇民，但其实你是酒鬼。你的能力没有效果，得到的信息也可能是错的。",
  "If you are executed, your team loses.": "如果你被处决，你的阵营落败。",
  "Each night, choose a player. They are poisoned until dusk tomorrow.": "每个夜晚，选择一名玩家：他会中毒直到明天黄昏。",
  "There are extra Outsiders in play, and fewer Townsfolk.": "场上会有额外的外来者，镇民相应减少。",
  "Each night, choose a player to kill. If you kill yourself, a Minion becomes the Imp.":
    "每个夜晚，选择一名玩家：他死亡。如果你选择了自己，一名爪牙会变成小恶魔。",
  "{shooter} shot {target} — they die.": "{shooter} 向 {target} 开枪——目标死亡。",
  "{shooter} shot {target} — nothing happens.": "{shooter} 向 {target} 开枪——无事发生。",

  // ---- player: night choice / vote ----
  "Choose two players.": "选择两名玩家。",
  "Confirm 2": "确认 2 人",
  "Choice submitted — waiting…": "已提交选择——请稍候…",
  "Choose a player (not yourself).": "选择一名玩家（不能是你自己）。",
  "Choose a player.": "选择一名玩家。",
  "{name} has been nominated. How do you vote?": "{name} 被提名了。你要投票吗？",
  Someone: "某人",
  "Vote submitted — waiting…": "已投票——请稍候…",

  // ---- server: info reveals sent to players ----
  "Yes — one of them is the Demon.": "是——他们之中有一人是恶魔。",
  "No — neither of them is the Demon.": "否——他们都不是恶魔。",
  "There are no Outsiders in play.": "场上没有外来者。",

  // ---- server: night-step candidate labels (host) ----
  "True: Yes": "真：是",
  "True: No": "真：否",
  "False: Yes": "假：是",
  "False: No": "假：否",
  "True: no Outsiders in play": "真：场上没有外来者",
  "False: no Outsiders in play": "假：场上没有外来者",

  // ---- server: reminder tokens ----
  "Red herring": "红鲱鱼（干扰项）",
  "Shot used": "已开枪",
  "Ability used": "能力已使用",
  Protected: "受保护",
  Poisoned: "中毒",

  // ---- server: win reasons ----
  "The Saint was executed.": "圣徒被处决了。",
  "The Demon has died.": "恶魔已死亡。",
  "Evil has reached parity with good.": "邪恶阵营人数已与正义阵营持平。",

  // ---- server: errors ----
  "Assign the Drunk from the setup screen (it needs a believed Townsfolk).":
    "请在设置界面分配酒鬼（需要指定其自以为是的镇民）。",
  "Resolve the current nomination first.": "请先结算当前的提名。",
  "The Slayer's shot can only be used during the day.": "猎手只能在白天开枪。",
  "The Slayer has already used their shot.": "猎手已经开过枪了。",
  "No step is currently active.": "当前没有进行中的夜晚步骤。",
  "Seat list length mismatch.": "座位列表长度不一致。",
  "A player cannot nominate themselves.": "玩家不能提名自己。",
  "This player has already nominated today.": "该玩家今天已经提名过了。",
  "This player has already been nominated today.": "该玩家今天已经被提名过了。",
  "This player's ghost vote is already spent.": "该玩家的死者票已经用掉了。",
  none: "无",
});

i18n.addPatterns([
  // ---- info reveals sent to a player's phone (game:botc-info) ----
  [/^There are (\d+) pair\(s\) of evil players sitting next to each other\.$/, "有 $1 对邪恶玩家相邻而坐。"],
  [/^(\d+) of your alive neighbours are evil\.$/, "与你相邻的存活玩家中有 $1 名是邪恶的。"],
  // Nicknames are kept verbatim (a player called "Chef" stays "Chef");
  // only the character id is translated.
  [/^One of (.+) and (.+) is the (\w+)\.$/, (m, tr) => m[1] + " 和 " + m[2] + " 之中有一人是" + tr(m[3]) + "。"],
  [/^Your Demon is (.+) \((\w+)\)\.$/, (m, tr) => "你的恶魔是 " + m[1] + "（" + tr(m[2]) + "）。"],
  [
    /^Your Minions? (?:is|are) (.*)\. Possible bluffs: (.*)\.$/,
    (m, tr) => {
      // "Dan (Poisoner), Eve (Baron)" -> "Dan（投毒者）、Eve（男爵）"; only the
      // "(Label)" right before a separator/end is a character.
      const minions = m[1].replace(/ \(([A-Z][A-Za-z ]*)\)(, |$)/g, (x, label, sep) => "（" + tr(label) + "）" + (sep ? "、" : ""));
      const bluffs = m[2] ? m[2].split(", ").map(tr).join("、") : tr("none");
      return "你的爪牙：" + minions + "。可用的伪装身份：" + bluffs + "。";
    },
  ],

  // ---- night-step candidate labels (host night panel) ----
  [/^True: (\d+) pair\(s\)$/, "真：$1 对"],
  [/^False: (\d+) pair\(s\)$/, "假：$1 对"],
  [/^True: (\d+) evil neighbour\(s\)$/, "真：$1 名邪恶邻座"],
  [/^False: (\d+) evil neighbour\(s\)$/, "假：$1 名邪恶邻座"],
  [/^True: reveals (\w+)$/, "真：告知 $1"],
  [/^False: reveals (\w+)$/, "假：告知 $1"],
  [/^Reveal all Minions \((.*)\) and 3 bluffs$/, (m) => "告知所有爪牙（" + m[1] + "）和 3 个伪装身份"],
  [/^Reveal the Demon: (.+) \((\w+)\)$/, (m, tr) => "告知恶魔：" + m[1] + "（" + tr(m[2]) + "）"],

  // ---- reminder tokens ----
  [/^Master: (.+)$/, (m) => "主人：" + m[1]],

  // ---- errors ----
  [/^Blood on the Clocktower needs 5-15 players \(got (\d+)\)\.$/, "血染钟楼需要 5–15 名玩家（当前 $1 名）。"],
  [/^Seat (\d+) is not the Slayer\.$/, "$1 号座位不是猎手。"],
  [/^Unknown seat id: (.+)$/, (m) => "未知的座位编号：" + m[1]],
  [/^Unknown character id: (.+)$/, (m) => "未知的角色编号：" + m[1]],
  [/^The Drunk needs a believed Townsfolk \(got (.+)\)\.$/, "酒鬼需要指定一个自以为是的镇民（当前为$1）。"],
  [/^Requested (\d+) characters for (\d+) seats\.$/, "为 $2 个座位请求了 $1 个角色。"],
  [/^Requested (\d+) (\w+), but this plan only has (\d+) implemented\.$/, "请求了 $1 个$2，但目前只实现了 $3 个。"],
  [/^Step (\S+) does not take a player-driven choice\.$/, "步骤“$1”不需要玩家做选择。"],
  [/^Step (\S+) requires a player-driven choice, not a candidate pick\.$/, "步骤“$1”需要玩家做选择，而不是选择候选信息。"],
  [/^No distribution table entry for (\d+) players\.$/, "没有 $1 人的角色分配表。"],
]);
