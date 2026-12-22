// zh-player.js
// 华文 strings for the player (phone) page: static text in
// public/player/index.html (keyed by the exact trimmed text node /
// attribute) and the t("…") strings in public/player/player.js.
// Shared terms (game names, roles, teams, common buttons) live in
// zh-common.js — reuse those, don't redefine them here.
i18n.add({
  // ---- host connection notice ----
  "The host lost connection. Waiting for them to come back…": "主持人连接中断，正在等待重连…",

  // ---- index.html: page / join ----
  "Join Party Game": "加入派对游戏",
  "Get in here!": "快进来！",
  "Room code": "房间号",
  "ROOM CODE": "房间号",
  "Your name": "你的名字",
  "Join Room": "加入房间",

  // ---- waiting room ----
  "You made it!": "你来啦！",
  "The host is busy looking professional. This screen changes by itself when the game starts.": "主持人正在假装很专业。游戏开始时，这里会自动切换。",
  "Who's here": "谁在这里",

  // ---- audio (Find the Imposter) ----
  "Put your earphones in": "戴上耳机",
  "Tap below when ready — the host will start playback for everyone at the same moment.":
    "准备好就点下面 — 主持人会让大家同时开始播放。",
  "I'm Ready": "我准备好了",
  "Waiting for the host to start playback…": "等主持人开始播放…",
  "This video couldn't be loaded — ask the host to pick a different link.":
    "这个视频加载不了 — 叫主持人换个链接。",

  // ---- word reveal (Word Wolf) ----
  "Your Word": "你的词",
  "Remember it, but don't say it out loud.": "记住它，但千万别说出来。",
  "I'm Ready to Vote": "我准备好投票了",

  // ---- Avalon ----
  "Your Role": "你的角色",
  "Waiting for the host to begin the quests…": "等主持人开始任务…",
  "Propose a Team": "组队",
  "Propose Team": "提交队伍",
  "Vote on the Team": "为队伍投票",
  "Approve": "同意",
  "Reject": "反对",
  "On the Quest": "执行任务",
  "Success": "成功",
  "Fail": "失败",
  "Assassin's Guess": "刺客出手",
  "Confirm Guess": "确认猜测",
  "Good": "正义",
  "Evil": "邪恶",
  "You see Evil: {names}": "你看到的邪恶方：{names}",
  "Merlin and Morgana (in some order): {names}": "梅林和莫甘娜（顺序不定）：{names}",
  "Your fellow Evil players: {names}": "你的邪恶队友：{names}",
  "You have no special knowledge this game.": "这局你没有特殊情报。",
  "Quest resolved — waiting for the host to start the next quest…": "任务结束 — 等主持人开始下一个任务…",
  "You're the leader — pick {n} players for the quest.": "你是队长 — 选 {n} 个人去执行任务。",
  "Waiting for {name} to propose a team of {n}.": "等 {name} 选出 {n} 人队伍。",
  "Proposed team: {names}": "提议的队伍：{names}",
  "Vote submitted — waiting for others…": "已投票 — 等其他人…",
  "Approved! ({breakdown})": "通过！（{breakdown}）",
  "Rejected. ({breakdown})": "被否决。（{breakdown}）",
  "You're on the quest — submit your vote.": "你在任务队里 — 快投票。",
  "{names} are on a secret mission…": "{names} 正在执行秘密任务…",
  "Vote submitted — waiting for the rest of the team…": "已投票 — 等其他队员…",
  "Pick who you think Merlin is.": "选出你觉得是梅林的人。",
  "The Assassin is deciding Merlin's fate…": "刺客正在决定梅林的命运…",
  "Game interrupted — a player disconnected.": "游戏中断 — 有玩家断线了。",
  "Good wins! The quests were completed.": "正义方赢了！任务全部完成。",
  "Evil wins!": "邪恶方赢了！",

  // ---- voting (Find the Imposter / Word Wolf) ----
  "Who's the odd one out?": "谁怪怪的？",
  "Discuss with the group, then vote below whenever you're ready.": "跟大家讨论，准备好就在下面投票。",
  "Confirm Vote": "确认投票",
  "Skip — no vote this round": "跳过 — 这回合不投",
  "That guess couldn't be submitted — pick again.": "这个猜测提交不了 — 再选一次。",
  "That vote couldn't be submitted — pick again.": "这一票投不了 — 再选一次。",
  "Round Results": "回合结果",
  "Waiting for host to start the next round…": "等主持人开始下一回合…",
  "You're a ghost now": "你变成鬼了",
  "You've been voted out. Haunt the others. Each round's result still shows up here.": "你被投出局了。尽情吓唬他们吧，每回合的结果还是会显示在这里。",
  "{name} was voted out — they were the imposter. {n} players remain.":
    "{name} 被投出局 — 他就是卧底！还剩 {n} 个玩家。",
  "{name} was voted out — they were NOT the imposter. {n} players remain.":
    "{name} 被投出局 — 他不是卧底！还剩 {n} 个玩家。",
  "{name} was voted out — they were the wolf. {n} players remain.":
    "{name} 被投出局 — 他就是卧底！还剩 {n} 个玩家。",
  "{name} was voted out — they were NOT the wolf. {n} players remain.":
    "{name} 被投出局 — 他不是卧底！还剩 {n} 个玩家。",
  "No one was eliminated this round. {n} players remain.": "这回合没人出局。还剩 {n} 个玩家。",
  "Nothing left to press. The host will bring everyone back to the lobby.": "不用再按什么了，主持人会带大家回到大厅。",
  "Nothing left to press. The host will bring everyone back to the lobby.": "不用再按什么了，主持人会带大家回到大厅。",
  "Busted! The crew caught the imposter.": "露馅了！大家抓到卧底了！",
  "Fooled you all! The imposter got away.": "全都被骗了！卧底成功逃脱！",
  "Busted! The crew caught the wolf.": "露馅了！大家抓到卧底了！",
  "Fooled you all! The wolf got away.": "全都被骗了！卧底成功逃脱！",
  "{result} It was {name}.": "{result}卧底是 {name}。",
  eliminated: "出局",
  survived: "活下来了",

  // ---- Slip-Up ----
  "You got caught! New word/action assigned.": "你被抓到了！已换新的词/动作。",
  "You can't see your own word or action — everyone else can.": "你看不到自己的词或动作 — 但别人都看得到。",
  "Live Scoreboard": "实时计分板",
  "{n} caught": "被抓 {n} 次",
  "{name} wins with the fewest catches!": "{name} 被抓最少，赢了！",
  "No players left to rank.": "没有玩家可以排名。",

  // ---- Who Wrote That? ----
  "Be funny. It's anonymous.": "尽管搞笑，反正匿名。",
  "Your anonymous answer": "你的匿名答案",
  "Your anonymous answer…": "你的匿名答案…",
  "Submit Answer": "提交答案",
  "Answer submitted — you can still edit it until everyone's in.": "答案已提交 — 大家交完之前还可以改。",
  "Who on earth wrote this?": "这到底是谁写的？",
  "Guess submitted — waiting for others…": "已提交猜测 — 等其他人…",
  Reveal: "揭晓",
  "Waiting for the host to continue…": "等主持人继续…",
  "Final Scores": "最终得分",
  "{name} disconnected — voided, no points.": "{name} 断线了 — 本题作废，不计分。",
  nobody: "没人",
  "Written by {author}. Correctly guessed by: {guessers}. Fooled {fooled} — +{bonus} bonus.":
    "作者是 {author}。猜对的人：{guessers}。骗到 {fooled} 人 — 奖励 +{bonus}。",
  "It's a tie: {names}!": "平手：{names}！",
  "{names} wins!": "{names} 赢了！",

  // ---- prompt submission widget ----
  "Submit a prompt": "投稿题目",
  "Submit a question": "投稿问题",
  "Submit a category": "投稿类别",
  "Prompt idea": "题目点子",
  "Your secret prompt idea…": "你的秘密题目点子…",
  Send: "发送",
  "Sent! It'll show up in a future round.": "发送了！之后的回合会出现。",

  // ---- X People in This Room ----
  "Be honest. We can't tell.": "老实说，反正没人知道。",
  "Your answer is never shown to anyone — only the total count.": "没人会看到你的答案 — 只显示总人数。",
  YES: "是",
  NO: "不是",
  // "How many players (out of <span>N</span>) do you think said yes?"
  "How many players (out of": "你猜这",
  ") do you think said yes?": "人里有几个说「是」？",
  "Decrease prediction": "减少猜测",
  "Increase prediction": "增加猜测",
  "Submitted — waiting for others…": "已提交 — 等其他人…",
  "out of {n} players said yes": "人说「是」（共 {n} 人）",
  "You guessed {n} — +{points} points": "你猜 {n} — +{points} 分",

  // ---- Pass the Bomb ----
  "Someone has the bomb": "炸弹在某人手上",
  "Phew. Someone else has the bomb.": "呼…炸弹在别人手上。",
  "Your bomb! Talk fast!": "炸弹在你手上！快说！",
  "PASS!": "传！",
  "BOOM!": "砰！",
  "{name} was holding the bomb. A moment of silence, please.": "炸弹在 {name} 手上爆了，默哀三秒。",
  "Final Booms": "最终爆炸次数",
  "Tied fewest booms: {names}!": "并列最少爆炸：{names}！",
  "{names} had the fewest booms!": "{names} 爆得最少！",

  // ---- Secret Missions ----
  "Your Missions": "你的任务",
  "Complete these in real life, sneakily. Claim when done.": "在现实中偷偷完成，做完就领取。",
  "Accuse Someone": "指认别人",
  "Player to accuse": "要指认的玩家",
  "Mission they completed": "他完成的任务",
  Accuse: "指认",
  // "<span>3</span> accusations left"
  "accusations left": "次指认机会",
  "Mission Board": "任务板",
  "The Reveal": "大揭晓",
  Claim: "领取",
  open: "进行中",
  claimed: "已完成",
  busted: "被抓包",
  "Accusation submitted…": "已提交指认…",
  "{accuser} correctly busted {target}!": "{accuser} 成功抓包 {target}！",
  "{accuser} accused {target} and missed.": "{accuser} 指认 {target}，但猜错了。",
  "Tied: {names}!": "平手：{names}！",
  "{names} wins the night!": "{names} 是今晚的赢家！",

  // ---- Blood on the Clocktower (static parts of index.html) ----
  "Your Role": "你的角色",
  "The Storyteller will call on you when it's your turn.": "轮到你时说书人会叫你。",
  "Your Turn": "轮到你了",
  "Time to Vote": "投票时间",
  "Yes": "是",
  "No": "否",

  // ---- Punishment Wheel ----
  "Punishment idea": "惩罚点子",
  "Suggest a Punishment": "提议惩罚",
  "Punishment idea": "惩罚点子",
  "Your punishment idea...": "你的惩罚点子…",
  "Sending…": "发送中…",
  "Added!": "加好了！",

  // ---- join / connection ----
  "Enter both room code and your name.": "请输入房间号和你的名字。",
  "Host disconnected. The room has closed.": "主持人断线了，房间已关闭。",
  "Christmas page": "圣诞页面",
});

// Reconnect / lobby
i18n.add({
  "Tap to resume the music": "点一下继续播放音乐",
  "The host removed you from the room.": "主持人把你移出了房间。",
});
