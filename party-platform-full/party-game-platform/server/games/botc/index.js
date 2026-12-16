// index.js (games/botc)
// Socket wiring for Blood on the Clocktower.

const stateModule = require("./state");
const grimoire = require("./grimoire");
const dealing = require("./dealing");
const distribution = require("./distribution");
const characters = require("./characters");
const nightLoop = require("./nightLoop");
const voting = require("./voting");
const slayer = require("./slayer");
const virgin = require("./virgin");
const winConditions = require("./winConditions");

const meta = {
  id: "botc",
  name: "Blood on the Clocktower",
  description: "A human Storyteller runs a game of hidden roles, night information, and sequential day voting.",
  minPlayers: 5,
  maxPlayers: 15,
  supportedModes: ["multiplayer"],
  // Sent to every client via the existing gameRegistry.listGames() ->
  // host:room-created/host:room-reclaimed payload, with zero new wiring --
  // the host UI's setup screen needs this table to warn (never block, per
  // spec's governing principle) when a deal doesn't match expectations,
  // and duplicating these 11 rows client-side would risk silently drifting
  // from distribution.js's own copy.
  distributionTable: distribution.BASE_TABLE,
};

// state.day.currentNomination.votes is a Map (voting.js's internal
// representation) -- a Map does not survive socket.io's JSON serialization
// (it silently arrives client-side as `{}`), so it must be converted to a
// plain array before this view is emitted.
function publicNomination(nomination) {
  if (!nomination) return null;
  return {
    nominatorSeatId: nomination.nominatorSeatId,
    nomineeSeatId: nomination.nomineeSeatId,
    order: nomination.order,
    currentVoterIndex: nomination.currentVoterIndex,
    votes: Array.from(nomination.votes.entries()).map(([seatId, voted]) => ({ seatId, voted })),
  };
}

function nick(state, seatId) {
  const s = stateModule.findSeatById(state, seatId);
  return s ? s.nickname : null;
}

// Without this, the Storyteller (and this task's e2e test) has no way to
// know whether the currently-active night step needs a player-driven
// choice (host:botc-night-choice) or a candidate pick (host:botc-night-
// candidate) -- or who it's currently running for. This is the one piece
// of "what do I do next" state a real grimoire UI absolutely needs, so it
// belongs in this plan's snapshot even though the rest of the UI does not.
function publicNightStep(state) {
  if (state.phase !== "night") return null;
  const step = nightLoop.currentStep(state);
  if (!step) return null;
  return {
    stepId: step.stepId,
    seatId: step.seat.seatId,
    nickname: step.seat.nickname,
    requiresChoice: step.requiresChoice,
    candidates: step.candidates,
  };
}

// The host is the Storyteller: the one party in the whole game entitled to
// every seat's TRUE character, believed character, and alignment. This is
// the grimoire itself -- withholding it here (as the earlier backend-only
// snapshot did, since it only needed phase/day/nightStep for its own e2e
// test) makes a real grimoire UI impossible to build. onPlayerRejoined
// below is what makes sure this richer view never reaches an actual player.
function publicStateView(state) {
  return {
    phase: state.phase,
    dayNumber: state.dayNumber,
    seats: state.seats.map((seat) => ({
      seatId: seat.seatId,
      nickname: seat.nickname,
      characterId: seat.characterId,
      believedCharacterId: seat.believedCharacterId,
      alignment: seat.alignment,
      alive: seat.alive,
      usedDeadVote: seat.usedDeadVote,
      verbal: seat.verbal,
      reminders: seat.reminders.map((r) => ({ id: r.id, kind: r.kind, label: r.label })),
    })),
    day: state.day
      ? {
          nominationsMade: state.day.nominationsMade,
          nominationsReceived: state.day.nominationsReceived,
          currentNomination: publicNomination(state.day.currentNomination),
          onBlock: state.day.onBlock,
          voteTimerMs: state.day.voteTimerMs,
          verbalMode: state.day.verbalMode,
          pendingVirgin: state.day.pendingVirgin
            ? {
                ...state.day.pendingVirgin,
                nominatorNickname: nick(state, state.day.pendingVirgin.nominatorSeatId),
                nomineeNickname: nick(state, state.day.pendingVirgin.nomineeSeatId),
                nominatorRegistersAsTownsfolk:
                  characters.teamOf(
                    (stateModule.findSeatById(state, state.day.pendingVirgin.nominatorSeatId) || {}).characterId
                  ) === "townsfolk",
              }
            : null,
          pendingSlayer: state.day.pendingSlayer
            ? {
                ...state.day.pendingSlayer,
                shooterNickname: nick(state, state.day.pendingSlayer.shooterSeatId),
                targetNickname: nick(state, state.day.pendingSlayer.targetSeatId),
                targetRegistersAsDemon:
                  characters.teamOf(
                    (stateModule.findSeatById(state, state.day.pendingSlayer.targetSeatId) || {}).characterId
                  ) === "demon",
              }
            : null,
        }
      : null,
    nightStep: publicNightStep(state),
    infoLog: state.infoLog,
    ended: state.ended,
  };
}

function emitState(room, io) {
  io.to(room.hostId).emit("host:botc-state", { state: publicStateView(room.gameState) });
}

function applyWinCheckAndMaybeEnd(room, io, context = {}) {
  const verdict = winConditions.checkWinCondition(room.gameState, context);
  if (verdict) {
    room.gameState.ended = verdict;
    room.gameState.phase = "ended";
    room.state = "results";
    clearVoteTimer(room); // no vote survives the game ending
    io.in(room.code).emit("game:botc-ended", verdict);
  }
}

// Hoisted to module scope (see this task's description) so onPlayerRejoined
// can call them too -- none of the three ever referenced socket/ctx, only
// their own (room, io) parameters, so this is a pure relocation.
function maybeEndNight(room) {
  if (room.gameState.phase === "night" && nightLoop.isNightOver(room.gameState)) {
    room.gameState.phase = "day-discussion";
    voting.startDay(room.gameState);
  }
}

// Fires whenever the current night step needs a player-driven choice, so
// that player's phone gets a targeted, minimal prompt -- matching the
// spec's own framing ("the app lights up one phone at a time") rather
// than a general state broadcast, which would also leak grimoire-only
// information (reminders, other players' alignment) to every player.
// Pseudo-steps (minion-info/demon-info) never require a choice, so this
// never fires for them.
function maybePromptNightChoice(room, io) {
  if (room.gameState.phase !== "night") return;
  const step = nightLoop.currentStep(room.gameState);
  if (!step || !step.requiresChoice) return;
  const excludeSelf = step.requiresChoice.type === "select-one-player-excluding-self";
  const allTargets = room.gameState.seats.map((s) => ({ seatId: s.seatId, nickname: s.nickname, alive: s.alive }));
  const targets = excludeSelf ? allTargets.filter((s) => s.seatId !== step.seat.seatId) : allTargets;
  io.to(step.seat.playerToken).emit("game:botc-your-turn", {
    choiceType: step.requiresChoice.type,
    targets,
  });
}

// Fires whenever it's a specific seat's turn to vote on the current
// nomination, targeting just that player's phone with the minimal
// context needed to decide (who's nominated) -- matching
// maybePromptNightChoice's same "lights up one phone" design.
// nomination.currentVoterIndex is voting.js's own single source of truth
// for whose turn it is; this only reads it (and fast-forwards past seats
// that can never cast a vote -- see advancePastIneligibleVoters).
function maybePromptVoteTurn(room, io) {
  clearVoteTimer(room);
  const st = room.gameState;
  const nomination = st.day && st.day.currentNomination;
  if (!nomination) return;
  voting.advancePastIneligibleVoters(st);
  const voterSeatId = nomination.order[nomination.currentVoterIndex];
  if (voterSeatId === undefined) return; // every seat in this nomination has already voted
  const voterSeat = stateModule.findSeatById(st, voterSeatId);
  if (!voterSeat) return;
  const nomineeSeat = stateModule.findSeatById(st, nomination.nomineeSeatId);

  // Verbal mode (global or this seat): no phone prompt, no auto-pass timer --
  // the Storyteller casts this vote by hand via host:botc-vote. The
  // clearVoteTimer(room) at the top of the function still always ran.
  if (voting.shouldPromptVoter(st, voterSeatId)) {
    io.to(voterSeat.playerToken).emit("game:botc-your-turn-to-vote", {
      nomineeSeatId: nomination.nomineeSeatId,
      nomineeNickname: nomineeSeat ? nomineeSeat.nickname : null,
    });

    const ms = st.day.voteTimerMs;
    if (ms > 0) {
      room.botcVoteTimer = setTimeout(() => {
        room.botcVoteTimer = null;
        const cur = st.day && st.day.currentNomination;
        if (!cur || cur.order[cur.currentVoterIndex] !== voterSeatId) return; // already voted
        const r = voting.castVote(st, voterSeatId, false);
        // A dead seat whose ghost vote is spent can't be recorded -- castVote
        // rejects it without advancing, so step past it or the timer spins.
        if (r && r.error) voting.forceSkipVoter(st);
        maybePromptVoteTurn(room, io);
        emitState(room, io);
      }, ms);
      room.botcVoteTimer.unref();
    }
  }
}

// Game-owned timeout cleanup, mirroring passTheBomb.js's fuseTimeout/onReset:
// a locked phone that never votes would otherwise stall the sequence, so the
// timer auto-passes the current voter. Cleared on reset so a stray callback
// never fires against a room whose game is gone.
function clearVoteTimer(room) {
  if (room.botcVoteTimer) {
    clearTimeout(room.botcVoteTimer);
    room.botcVoteTimer = null;
  }
}

function onReset(room) {
  clearVoteTimer(room);
}

// Seat order is normally just room.players' Map insertion (join) order, but
// spec §6 requires the Storyteller to be able to arrange seat order BEFORE
// the first night (physical seating rarely matches join order), and both
// host:botc-start/host:botc-manual-deal assign seatId 1..N in one shot at
// deal time with no later opportunity to change it before night 1 begins.
// seatOrder (an array of player tokens) is optional and purely additive --
// every existing caller (including test/e2e-botc.js's Scenario 1/2) omits
// it and gets today's exact behavior back via the fallback.
function orderedPlayerEntries(room, seatOrder) {
  const all = Array.from(room.players.values());
  if (!Array.isArray(seatOrder) || seatOrder.length !== all.length) return all;
  const byToken = new Map(all.map((p) => [p.id, p]));
  const ordered = seatOrder.map((token) => byToken.get(token)).filter(Boolean);
  // A seatOrder containing a duplicate token (e.g. [A, A, C] for players
  // A/B/C) would resolve to the right LENGTH (3) while silently dropping B
  // and seating A twice -- checking the count of UNIQUE tokens too catches
  // that, alongside the already-covered "unknown token" case.
  const uniqueTokenCount = new Set(seatOrder).size;
  return ordered.length === all.length && uniqueTokenCount === all.length ? ordered : all;
}

function attach(io, socket, ctx) {
  const { roomService } = ctx;

  function withHostRoom(code, fn) {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;
    // gameState may still belong to another game (e.g. one abandoned from a
    // setup screen); only a Blood on the Clocktower state has seats.
    if (!room.gameState || room.gameId !== meta.id || !Array.isArray(room.gameState.seats)) return;
    fn(room);
  }

  socket.on("host:botc-start", ({ code, seatOrder }) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;

    const state = stateModule.createInitialState();
    const playerEntries = orderedPlayerEntries(room, seatOrder);
    state.seats = playerEntries.map((p, i) => stateModule.createSeat(i + 1, p.id, p.nickname));

    const base = distribution.baseDistributionFor(state.seats.length);
    if (!base) {
      socket.emit("host:botc-error", { error: `Blood on the Clocktower needs 5-15 players (got ${state.seats.length}).` });
      return;
    }
    const dealResult = dealing.dealRandom(state, base);
    if (dealResult.error) {
      socket.emit("host:botc-error", { error: dealResult.error });
      return;
    }

    clearVoteTimer(room); // a re-deal without a reset must not orphan a timer
    room.gameId = meta.id;
    room.gameState = state;
    room.state = "in-progress";

    for (const seat of state.seats) {
      io.to(seat.playerToken).emit("game:botc-role", { characterId: seat.believedCharacterId, alignment: seat.alignment });
    }

    dealing.assignFortuneTellerRedHerring(state);
    nightLoop.startNight(state);
    maybePromptNightChoice(room, io);
    emitState(room, io);
  });

  socket.on("host:botc-manual-deal", ({ code, assignments, seatOrder }) => {
    // Not routed through withHostRoom -- gameState doesn't exist yet at this
    // point, and withHostRoom's own guard requires it to already be set.
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;

    const state = stateModule.createInitialState();
    const playerEntries = orderedPlayerEntries(room, seatOrder);
    state.seats = playerEntries.map((p, i) => stateModule.createSeat(i + 1, p.id, p.nickname));

    const dealResult = dealing.dealManual(state, assignments);
    if (dealResult.error) {
      socket.emit("host:botc-error", { error: dealResult.error });
      return;
    }

    clearVoteTimer(room); // a re-deal without a reset must not orphan a timer
    room.gameId = meta.id;
    room.gameState = state;
    room.state = "in-progress";

    for (const seat of state.seats) {
      io.to(seat.playerToken).emit("game:botc-role", { characterId: seat.believedCharacterId, alignment: seat.alignment });
    }

    dealing.assignFortuneTellerRedHerring(state);
    nightLoop.startNight(state);
    maybePromptNightChoice(room, io);
    emitState(room, io);
  });

  // Lets a (re)connecting host pull the current snapshot on demand --
  // host:room-reclaimed carries no botc state at all today, so without this
  // a host who refreshes or reconnects mid-game sees nothing until the next
  // mutation happens to fire emitState naturally.
  socket.on("host:botc-request-state", ({ code }) => {
    withHostRoom(code, (room) => {
      emitState(room, io);
    });
  });

  // Post-deal seat reordering (pre-deal ordering is seatOrder on
  // host:botc-start/host:botc-manual-deal, added by Task 1) -- spec §6:
  // "the Storyteller arranges seat order... and can reorder later."
  socket.on("host:botc-reorder-seats", ({ code, seatIds }) => {
    withHostRoom(code, (room) => {
      const result = grimoire.reorderSeats(room.gameState, seatIds);
      if (result.error) {
        socket.emit("host:botc-error", { error: result.error });
        return;
      }
      emitState(room, io);
    });
  });

  // Manual character/alignment override -- alignment is always derived from
  // the character's team (never accepted from the client separately), so a
  // Storyteller can never accidentally set a mismatched pair like "imp" +
  // "good".
  socket.on("host:botc-set-character", ({ code, seatId, characterId }) => {
    withHostRoom(code, (room) => {
      const seat = stateModule.findSeatById(room.gameState, seatId);
      if (!seat) return;
      const team = characters.teamOf(characterId);
      if (!team) return;
      // The Drunk needs a believed Townsfolk it cannot supply here, and
      // grimoire.setCharacter would force believedCharacterId to "drunk"
      // (a seat that never wakes and never registers as impaired). Deal the
      // Drunk from the setup screen's believed-character picker instead.
      if (characterId === "drunk") {
        socket.emit("host:botc-error", {
          error: "Assign the Drunk from the setup screen (it needs a believed Townsfolk).",
        });
        return;
      }
      grimoire.setCharacter(seat, characterId, dealing.alignmentForTeam(team));
      // A mid-game override to the Fortune Teller needs a red herring; the
      // idempotency guard in assignFortuneTellerRedHerring makes this safe
      // to call even when one already exists.
      if (characterId === "fortuneTeller") dealing.assignFortuneTellerRedHerring(room.gameState);
      emitState(room, io);
    });
  });

  // Manual life-state override -- covers both a Storyteller correcting a
  // mistaken execution and reviving/killing a seat for any other reason the
  // grimoire's own automation doesn't cover. host:botc-execute (unchanged)
  // remains the normal path for an on-block execution.
  socket.on("host:botc-set-alive", ({ code, seatId, alive }) => {
    withHostRoom(code, (room) => {
      const seat = stateModule.findSeatById(room.gameState, seatId);
      if (!seat) return;
      grimoire.setAlive(seat, alive);
      applyWinCheckAndMaybeEnd(room, io);
      emitState(room, io);
    });
  });

  // Free-text reminder tokens -- every character's own applyChoice already
  // adds its own typed reminders (poisoned, etc.) automatically; this is
  // the Storyteller's manual escape hatch for anything the character
  // modules don't cover (spec §6: "plus free-text custom tokens"), plus the
  // typed kinds the engine reads: re-placing a Fortune Teller red herring
  // that was moved, or a Monk/Poisoner reminder the Storyteller wants to
  // set by hand. Kind is whitelisted so a client cannot invent one.
  socket.on("host:botc-add-reminder", ({ code, seatId, label, kind }) => {
    withHostRoom(code, (room) => {
      const seat = stateModule.findSeatById(room.gameState, seatId);
      if (!seat || !label) return;
      const KINDS = new Set(["custom", "red-herring", "protected", "poisoned", "used"]);
      const k = KINDS.has(kind) ? kind : "custom";
      grimoire.addReminder(room.gameState, seat, k, null, label);
      emitState(room, io);
    });
  });

  socket.on("host:botc-remove-reminder", ({ code, seatId, reminderId }) => {
    withHostRoom(code, (room) => {
      const seat = stateModule.findSeatById(room.gameState, seatId);
      if (!seat) return;
      grimoire.removeReminder(seat, reminderId);
      emitState(room, io);
    });
  });

  socket.on("host:botc-night-choice", ({ code, choice }) => {
    withHostRoom(code, (room) => {
      nightLoop.submitChoice(room.gameState, choice);
      applyWinCheckAndMaybeEnd(room, io);
      maybeEndNight(room);
      maybePromptNightChoice(room, io);
      emitState(room, io);
    });
  });

  // The player-driven counterpart to host:botc-night-choice. A "your turn"
  // prompt is not proof of anything by itself -- this independently
  // re-derives whose turn it currently is and rejects anyone else, exactly
  // as if the prompt had never been sent.
  socket.on("player:botc-night-choice", ({ code, choice }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameState || room.gameId !== meta.id) return;
    const step = nightLoop.currentStep(room.gameState);
    if (!step || !step.requiresChoice) return;
    if (step.seat.playerToken !== socket.data.token) return;
    nightLoop.submitChoice(room.gameState, choice);
    applyWinCheckAndMaybeEnd(room, io);
    maybeEndNight(room);
    maybePromptNightChoice(room, io);
    emitState(room, io);
  });

  socket.on("host:botc-night-candidate", ({ code, candidateId, verbal }) => {
    withHostRoom(code, (room) => {
      const step = nightLoop.currentStep(room.gameState);
      const result = nightLoop.submitCandidate(room.gameState, candidateId);
      if (step && result.chosenCandidate) {
        const module = characters.getModuleForStep(step.stepId);
        const text = module.renderForPlayer(result.chosenCandidate.payload);
        // Verbal: the Storyteller reads this reveal aloud, so don't push it
        // to the player's phone -- but still log it, since the reveal was made.
        if (text) {
          stateModule.appendInfoLog(room.gameState, {
            night: room.gameState.dayNumber,
            seatId: step.seat.seatId,
            characterId: step.stepId,
            text,
            truthful: !!result.chosenCandidate.truthful,
          });
          if (!verbal) io.to(step.seat.playerToken).emit("game:botc-info", { text });
        }
      }
      maybeEndNight(room);
      maybePromptNightChoice(room, io);
      emitState(room, io);
    });
  });

  socket.on("host:botc-nominate", ({ code, nominatorSeatId, nomineeSeatId }) => {
    withHostRoom(code, (room) => {
      if (room.gameState.phase !== "day-discussion" || !room.gameState.day) return;
      if (room.gameState.day.pendingVirgin || room.gameState.day.currentNomination) {
        socket.emit("host:botc-error", { error: "Resolve the current nomination first." });
        return;
      }
      const result = voting.startNomination(room.gameState, nominatorSeatId, nomineeSeatId);
      if (result && result.error) {
        socket.emit("host:botc-error", { error: result.error });
        return;
      }
      if (!result.virginTrigger) maybePromptVoteTurn(room, io);
      emitState(room, io);
    });
  });

  // The Storyteller's ruling on a Virgin nomination the engine paused on
  // (state.day.pendingVirgin): whether the nominator is executed (execute)
  // and whether the nomination then proceeds to a vote (proceed). Either
  // way the Virgin's once-per-game ability is spent.
  socket.on("host:botc-virgin-resolve", ({ code, execute, proceed }) => {
    withHostRoom(code, (room) => {
      const pending = room.gameState.day && room.gameState.day.pendingVirgin;
      if (!pending) return;
      const virginSeat = stateModule.findSeatById(room.gameState, pending.nomineeSeatId);
      const nominatorSeat = stateModule.findSeatById(room.gameState, pending.nominatorSeatId);
      if (virginSeat) virgin.markUsed(room.gameState, virginSeat);

      if (execute && nominatorSeat && nominatorSeat.alive) {
        grimoire.setAlive(nominatorSeat, false);
        applyWinCheckAndMaybeEnd(room, io, { executedSeatId: pending.nominatorSeatId });
      }
      if (proceed && room.gameState.phase !== "ended") {
        voting.beginVoteFor(room.gameState, pending.nominatorSeatId, pending.nomineeSeatId);
        maybePromptVoteTurn(room, io);
      }
      room.gameState.day.pendingVirgin = null;
      emitState(room, io);
    });
  });

  // The Slayer's shot is public theatre, so the Storyteller enters it: they
  // name the shooter (must be the Slayer, shot unused) and the target. The
  // engine only records state.day.pendingSlayer -- whether anyone dies is
  // the Storyteller's call on host:botc-slayer-resolve, because a drunk or
  // poisoned Slayer's shot does nothing and the app cannot judge that.
  socket.on("host:botc-slayer-shot", ({ code, shooterSeatId, targetSeatId }) => {
    withHostRoom(code, (room) => {
      const st = room.gameState;
      if (st.phase !== "day-discussion" || !st.day) {
        socket.emit("host:botc-error", { error: "The Slayer's shot can only be used during the day." });
        return;
      }
      const shooter = stateModule.findSeatById(st, shooterSeatId);
      if (!shooter || !slayer.isSlayer(shooter)) {
        socket.emit("host:botc-error", { error: `Seat ${shooterSeatId} is not the Slayer.` });
        return;
      }
      if (slayer.hasUsedShot(shooter)) {
        socket.emit("host:botc-error", { error: "The Slayer has already used their shot." });
        return;
      }
      st.day.pendingSlayer = { shooterSeatId, targetSeatId };
      emitState(room, io);
    });
  });

  // The Storyteller's ruling on a pending Slayer shot. Either way the shot
  // is spent. A Slayer kill is not an execution, so applyWinCheckAndMaybeEnd
  // runs with no context -- but if the target was the Demon, the demon-dead
  // rule ends the game for good. The result broadcasts to the whole room:
  // the shot was said out loud, so the outcome is public too.
  socket.on("host:botc-slayer-resolve", ({ code, killed }) => {
    withHostRoom(code, (room) => {
      const st = room.gameState;
      const pending = st.day && st.day.pendingSlayer;
      if (!pending) return;
      const shooter = stateModule.findSeatById(st, pending.shooterSeatId);
      const target = stateModule.findSeatById(st, pending.targetSeatId);
      slayer.resolveShot(st, shooter, target, !!killed);
      st.day.pendingSlayer = null;
      io.in(room.code).emit("game:botc-slayer-result", {
        shooterSeatId: pending.shooterSeatId,
        targetSeatId: pending.targetSeatId,
        killed: !!killed,
        shooterNickname: nick(st, pending.shooterSeatId),
        targetNickname: nick(st, pending.targetSeatId),
      });
      applyWinCheckAndMaybeEnd(room, io);
      emitState(room, io);
    });
  });

  socket.on("host:botc-vote", ({ code, seatId, voted }) => {
    withHostRoom(code, (room) => {
      if (!room.gameState.day || !room.gameState.day.currentNomination) return;
      voting.castVote(room.gameState, seatId, voted);
      maybePromptVoteTurn(room, io);
      emitState(room, io);
    });
  });

  // The player-driven counterpart to host:botc-vote. Re-derives whose turn
  // it is directly from state.day.currentNomination -- the one source of
  // truth voting.js itself uses -- rather than trusting the client's claim
  // about which seat they are, so a stale or spoofed request from the wrong
  // player is silently ignored exactly like an out-of-turn host:botc-vote
  // targeting the wrong seatId would be.
  socket.on("player:botc-vote", ({ code, voted }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameState || room.gameId !== meta.id) return;
    if (room.gameState.phase !== "day-discussion") return;
    if (!room.gameState.day || !room.gameState.day.currentNomination) return;
    const nomination = room.gameState.day.currentNomination;
    const currentSeatId = nomination.order[nomination.currentVoterIndex];
    const seat = stateModule.findSeatByToken(room.gameState, socket.data.token);
    if (!seat || seat.seatId !== currentSeatId) return;
    voting.castVote(room.gameState, seat.seatId, voted);
    maybePromptVoteTurn(room, io);
    emitState(room, io);
  });

  socket.on("host:botc-resolve-vote", ({ code }) => {
    withHostRoom(code, (room) => {
      if (!room.gameState.day || !room.gameState.day.currentNomination) return;
      voting.resolveNomination(room.gameState);
      clearVoteTimer(room);
      emitState(room, io);
    });
  });

  // Global verbal mode: the Storyteller runs the whole day by hand, phones
  // out of the loop. Turning it on also kills any live auto-pass timer.
  socket.on("host:botc-set-verbal", ({ code, verbal }) => {
    withHostRoom(code, (room) => {
      if (!room.gameState.day) return;
      room.gameState.day.verbalMode = !!verbal;
      if (verbal) clearVoteTimer(room);
      emitState(room, io);
    });
  });

  // Per-seat verbal: just this one phone is out of the loop.
  socket.on("host:botc-set-seat-verbal", ({ code, seatId, verbal }) => {
    withHostRoom(code, (room) => {
      const seat = stateModule.findSeatById(room.gameState, seatId);
      if (seat) seat.verbal = !!verbal;
      emitState(room, io);
    });
  });

  // Storyteller adjusts the per-voter auto-pass timer (ms). 0 disables it.
  socket.on("host:botc-set-vote-timer", ({ code, ms }) => {
    withHostRoom(code, (room) => {
      if (!room.gameState.day) return;
      room.gameState.day.voteTimerMs = Math.max(0, Number(ms) || 0);
      emitState(room, io);
    });
  });

  // Storyteller records the current voter as a pass immediately (a locked
  // phone the Storyteller doesn't want to wait out).
  socket.on("host:botc-skip-voter", ({ code }) => {
    withHostRoom(code, (room) => {
      const nom = room.gameState.day && room.gameState.day.currentNomination;
      if (!nom) return;
      const voterSeatId = nom.order[nom.currentVoterIndex];
      if (voterSeatId === undefined) return;
      const r = voting.castVote(room.gameState, voterSeatId, false);
      if (r && r.error) voting.forceSkipVoter(room.gameState);
      maybePromptVoteTurn(room, io);
      emitState(room, io);
    });
  });

  socket.on("host:botc-execute", ({ code, seatId }) => {
    withHostRoom(code, (room) => {
      const seat = stateModule.findSeatById(room.gameState, seatId);
      const wasAlive = seat && seat.alive;
      if (seat) grimoire.setAlive(seat, false);
      applyWinCheckAndMaybeEnd(room, io, wasAlive ? { executedSeatId: seatId } : {});
      emitState(room, io);
    });
  });

  // The Storyteller calls this once dusk/execution is done and the game
  // hasn't ended, to move into the next night. nightLoop.startNight is only
  // otherwise called at game start (host:botc-start/host:botc-manual-deal),
  // so without this event the game would be stuck in "day-discussion"
  // forever after day 1 -- there is no automatic day-to-night transition.
  socket.on("host:botc-begin-night", ({ code }) => {
    withHostRoom(code, (room) => {
      applyWinCheckAndMaybeEnd(room, io);
      if (room.gameState.phase === "ended") return;
      // A nomination + armed vote timer, or an unanswered Virgin/Slayer
      // prompt, may still be live if the Storyteller clicks "Begin Night"
      // mid-day -- drop them all so nothing stale carries into the night
      // (the timer must not fire and cascade phone prompts; the prompts
      // must not reappear on the grimoire come day 2).
      clearVoteTimer(room);
      if (room.gameState.day) {
        room.gameState.day.currentNomination = null;
        room.gameState.day.pendingVirgin = null;
        room.gameState.day.pendingSlayer = null;
      }
      nightLoop.startNight(room.gameState);
      maybePromptNightChoice(room, io);
      emitState(room, io);
    });
  });
}

function onPlayerLeft(room, io, playerId) {
  // Seats are stable board positions; nothing to clean up on a lobby-only
  // departure (which is the only case index.js ever calls this for -- a
  // mid-game disconnect keeps the seat, per the durable-sessions plan).
}

// A returning player has lost every private message the game sent them.
// They get their own role again -- and, if it's genuinely their turn right
// now, a fresh copy of whichever prompt they would have otherwise missed.
// They do NOT get a state snapshot: publicStateView is the host's grimoire
// view (true characterId/believedCharacterId/alignment for every seat,
// including other players' evil identities) and must never reach a player.
function onPlayerRejoined(room, io, playerId) {
  const state = room.gameState;
  if (!state) return;
  const seat = stateModule.findSeatByToken(state, playerId);
  if (!seat) return;
  io.to(playerId).emit("game:botc-role", { characterId: seat.believedCharacterId, alignment: seat.alignment });
  maybePromptNightChoice(room, io);
  // Only re-prompt (and reset the vote timer) if it is this player's own turn
  // to vote; calling it for a different reconnecting player would cancel the
  // current voter's in-flight timer.
  const nom = state.day && state.day.currentNomination;
  if (nom && nom.order[nom.currentVoterIndex] === seat.seatId) {
    maybePromptVoteTurn(room, io);
  }
}

module.exports = { meta, attach, onPlayerLeft, onPlayerRejoined, onReset };
