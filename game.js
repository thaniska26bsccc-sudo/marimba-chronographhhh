(() => {
  "use strict";

  // Logical 16:9 canvas dimensions
  const LOGICAL_WIDTH = 1280;
  const LOGICAL_HEIGHT = 720;

  const GameState = Object.freeze({
    MENU: "MENU",
    INSTRUCTIONS: "INSTRUCTIONS",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    VICTORY: "VICTORY",
    GAME_OVER: "GAME_OVER",
    EXITED: "EXITED",
  });

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const engine = {
    state: GameState.MENU,
    currentLevel: 1,
    lastTimestamp: 0,
    elapsedTime: 0,
    ambientTime: 0,
    score: 0,
    combo: 0,
    successfulActivations: 0,
    selectedNodeIndex: 0,
    dialAngle: 0,
    dpr: 1,
  };

  const STAGE_BOUNDS = {
    minX: 140,
    maxX: LOGICAL_WIDTH - 140,
    minY: 465,
    maxY: 615,
  };

  // Solid AABB colliders for stage objects (marimba instruments)
  const solidObjects = [
    { x: 250 - 110, y: 445, w: 220, h: 55 },
    { x: LOGICAL_WIDTH - 250 - 110, y: 445, w: 220, h: 55 },
  ];

  const player = {
    x: LOGICAL_WIDTH / 2,
    y: 525,
    halfW: 16,
    halfH: 10,
    speed: 320,
    facing: 1,
    walkCycle: 0,
    swingTimer: 0,
    isMoving: false,
  };

  const keys = {
    ArrowLeft: false,
    ArrowRight: false,
    ArrowUp: false,
    ArrowDown: false,
    KeyA: false,
    KeyD: false,
  };

  // Split lap-hand mechanic: two independent chronograph hands linked to the two relay nodes
  const lapHands = [
    {
      id: 0,
      nodeId: "left",
      label: "C4 HAND",
      color: "#4cc9f0",
      angle: 0,
      speed: (Math.PI * 2) / 4,
      direction: 1,
      active: false,
    },
    {
      id: 1,
      nodeId: "right",
      label: "G4 HAND",
      color: "#f72585",
      angle: Math.PI,
      speed: (Math.PI * 2) / 2.8,
      direction: 1,
      active: false,
    },
  ];
  // Interactive marimba relay nodes with unique color, position, pitch, and activation state
  const relayNodes = [
    {
      id: "left",
      label: "C4",
      pitchHz: 261.63,
      color: "#4cc9f0",
      x: 250,
      y: 455,
      targetBeat: 0,
      synced: false,
      active: false,
      pulse: 0,
      feedbackType: "",
      feedbackTimer: 0,
    },
    {
      id: "right",
      label: "G4",
      pitchHz: 392.0,
      color: "#f72585",
      x: LOGICAL_WIDTH - 250,
      y: 455,
      targetBeat: 2,
      synced: false,
      active: false,
      pulse: 0,
      feedbackType: "",
      feedbackTimer: 0,
    },
  ];

  const tutorial = {
    visible: true,
    step: 0,
    moved: false,
    activated: false,
    splitUsed: false,
    steps: [
      {
        title: "1/4 • MOVEMENT",
        text: "Use Arrow Keys (← ↑ ↓ →) to move across the stage.",
      },
      {
        title: "2/4 • RELAY ACTIVATION",
        text: "Walk to a marimba & press Space, or Click any node to strike it.",
      },
      {
        title: "3/4 • SPLIT LAP-HANDS",
        text: "Each node controls its own chronograph hand (or press 1 / 2).",
      },
      {
        title: "4/4 • MASTER BEAT SYNC",
        text: "Watch the 4-beat bar: sync C4 on Beat 1 & G4 on Beat 3!",
      },
    ],
  };

  const masterBeat = {
    bpm: 100,
    beatInterval: 60 / 100,
    timer: 0,
    phase: 0,
    beatCount: 0,
    pulse: 0,
    lastJudgement: "",
    judgementColor: "#e9c46a",
    judgementTimer: 0,
  };

  const relayChallenge = {
    sequence: ["left", "right"],
    expectedIndex: 0,
    completed: false,
  };

  let audioCtx = null;

  function playMarimbaNote(frequency) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(frequency, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.56);
  }

  function playBeatTick(isDownbeat) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass || !audioCtx) return;
    if (audioCtx.state === "suspended") return;

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(isDownbeat ? 880 : 520, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(isDownbeat ? 0.12 : 0.06, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  function playSuccessChord(baseFreq) {
    playMarimbaNote(baseFreq);
    playMarimbaNote(baseFreq * 1.5);
  }

  function playErrorTone() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass || !audioCtx) return;
    if (audioCtx.state === "suspended") return;

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.22);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  // Ambient floating dust motes / fireflies for adventure-game atmosphere
  const motes = Array.from({ length: 28 }, (_, i) => ({
    x: ((i * 197) % LOGICAL_WIDTH),
    y: ((i * 131) % (LOGICAL_HEIGHT - 160)) + 40,
    radius: 1.2 + (i % 3) * 0.7,
    speed: 10 + (i % 5) * 4,
    phase: i * 0.8,
  }));

  /**
   * Configures the canvas backing store for crisp high-DPI rendering
   * while keeping a fixed logical coordinate space (1280x720).
   */
  function initCanvas() {
    engine.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * engine.dpr;
    canvas.height = LOGICAL_HEIGHT * engine.dpr;
    ctx.setTransform(engine.dpr, 0, 0, engine.dpr, 0, 0);
  }

  function setState(nextState) {
    engine.state = nextState;
  }

  const LEVEL_TIME_LIMIT = 45;

  const uiButtons = {
    retry: { x: LOGICAL_WIDTH / 2 - 195, y: 425, w: 175, h: 48, label: "RETRY" },
    nextLevel: { x: LOGICAL_WIDTH / 2 + 20, y: 425, w: 195, h: 48, label: "LEVEL 2 →" },
    play: { x: LOGICAL_WIDTH / 2 - 110, y: 365, w: 220, h: 48, label: "PLAY" },
    instructions: { x: LOGICAL_WIDTH / 2 - 110, y: 427, w: 220, h: 48, label: "INSTRUCTIONS" },
    exit: { x: LOGICAL_WIDTH / 2 - 110, y: 489, w: 220, h: 48, label: "EXIT" },
    resume: { x: LOGICAL_WIDTH / 2 - 110, y: 365, w: 220, h: 48, label: "RESUME" },
    restartLevel: { x: LOGICAL_WIDTH / 2 - 110, y: 427, w: 220, h: 48, label: "RESTART LEVEL" },
    mainMenu: { x: LOGICAL_WIDTH / 2 - 110, y: 489, w: 220, h: 48, label: "MAIN MENU" },
    back: { x: LOGICAL_WIDTH / 2 - 110, y: 525, w: 220, h: 48, label: "BACK TO MENU" },
  };

  const tiltingBeam = {
    x: LOGICAL_WIDTH / 2,
    y: 405,
    width: 240,
    angle: 0,
    angularVelocity: 0,
    crystalPos: 0,
    crystalVel: 0,
    balance: 0,
    maxTilt: 0.42,
    maxCrystalPos: 112,
  };

  const dampeners = [
    { x: 310, y: 505, radius: 68, targetBeat: 1, state: "idle", timer: 0 },
    { x: LOGICAL_WIDTH - 310, y: 505, radius: 68, targetBeat: 3, state: "idle", timer: 0 },
  ];

  function setupLevel(level) {
    engine.currentLevel = level;
    masterBeat.bpm = level === 1 ? 100 : 115;
    masterBeat.beatInterval = 60 / masterBeat.bpm;

    tiltingBeam.angle = 0;
    tiltingBeam.angularVelocity = 0;
    tiltingBeam.crystalPos = 0;
    tiltingBeam.crystalVel = 0;
    tiltingBeam.balance = 0;
    for (const d of dampeners) {
      d.state = "idle";
      d.timer = 0;
    }

    if (level === 1) {
      relayNodes.length = 0;
      relayNodes.push(
        { id: "left", label: "C4", pitchHz: 261.63, color: "#4cc9f0", x: 250, y: 455, targetBeat: 0, synced: false, active: false, pulse: 0, feedbackType: "", feedbackTimer: 0 },
        { id: "right", label: "G4", pitchHz: 392.0, color: "#f72585", x: LOGICAL_WIDTH - 250, y: 455, targetBeat: 2, synced: false, active: false, pulse: 0, feedbackType: "", feedbackTimer: 0 }
      );
      solidObjects.length = 0;
      solidObjects.push(
        { x: 250 - 110, y: 445, w: 220, h: 55 },
        { x: LOGICAL_WIDTH - 250 - 110, y: 445, w: 220, h: 55 }
      );
      relayChallenge.sequence = ["left", "right"];
    } else {
      relayNodes.length = 0;
      relayNodes.push(
        { id: "l1", label: "C4", pitchHz: 261.63, color: "#4cc9f0", x: 200, y: 485, targetBeat: 0, synced: false, active: false, pulse: 0, feedbackType: "", feedbackTimer: 0 },
        { id: "l2", label: "E4", pitchHz: 329.63, color: "#80ed99", x: 370, y: 425, targetBeat: 1, synced: false, active: false, pulse: 0, feedbackType: "", feedbackTimer: 0 },
        { id: "r1", label: "G4", pitchHz: 392.0, color: "#f72585", x: LOGICAL_WIDTH - 370, y: 425, targetBeat: 2, synced: false, active: false, pulse: 0, feedbackType: "", feedbackTimer: 0 },
        { id: "r2", label: "C5", pitchHz: 523.25, color: "#ffbe0b", x: LOGICAL_WIDTH - 200, y: 485, targetBeat: 3, synced: false, active: false, pulse: 0, feedbackType: "", feedbackTimer: 0 }
      );
      solidObjects.length = 0;
      for (const n of relayNodes) {
        solidObjects.push({ x: n.x - 95, y: n.y - 10, w: 190, h: 50 });
      }
      relayChallenge.sequence = ["l1", "l2", "r1", "r2"];
    }
  }

  function clearKeys() {
    for (const key in keys) {
      keys[key] = false;
    }
  }

  function startGame(level = 1) {
    clearKeys();
    setupLevel(level);
    engine.elapsedTime = 0;
    engine.score = 0;
    engine.combo = 0;
    engine.successfulActivations = 0;
    engine.selectedNodeIndex = 0;
    engine.dialAngle = 0;
    player.x = LOGICAL_WIDTH / 2;
    player.y = 525;
    player.facing = 1;
    player.walkCycle = 0;
    player.isMoving = false;
    for (const node of relayNodes) {
      node.active = false;
      node.synced = false;
      node.pulse = 0;
      node.feedbackType = "";
      node.feedbackTimer = 0;
    }
    lapHands[0].angle = 0;
    lapHands[0].active = false;
    lapHands[1].angle = Math.PI;
    lapHands[1].active = false;
    masterBeat.timer = 0;
    masterBeat.phase = 0;
    masterBeat.beatCount = 0;
    masterBeat.pulse = 0;
    masterBeat.lastJudgement = "";
    masterBeat.judgementTimer = 0;
    tutorial.step = 0;
    tutorial.moved = false;
    tutorial.activated = false;
    tutorial.splitUsed = false;
    relayChallenge.expectedIndex = 0;
    relayChallenge.completed = false;
    setState(GameState.PLAYING);
  }

  function isPlayerInDampener() {
    if (engine.currentLevel < 2) return false;
    return dampeners.some(
      (d) => d.state === "active" && Math.hypot(player.x - d.x, player.y - d.y) <= d.radius
    );
  }

  function evaluateRelaySync(node) {
    if (relayChallenge.completed) return;

    if (isPlayerInDampener()) {
      node.feedbackType = "incorrect";
      node.feedbackTimer = 0.85;
      masterBeat.lastJudgement = "DAMPENER INTERFERENCE!";
      masterBeat.judgementColor = "#e63946";
      masterBeat.judgementTimer = 0.95;
      engine.combo = 0;
      playErrorTone();
      return;
    }

    const expectedNodeId = relayChallenge.sequence[relayChallenge.expectedIndex];
    if (node.id !== expectedNodeId) {
      node.feedbackType = "incorrect";
      node.feedbackTimer = 0.85;
      masterBeat.lastJudgement = `SEQUENCE: ACTIVATE ${expectedNodeId === "left" ? "C4" : "G4"} FIRST!`;
      masterBeat.judgementColor = "#e63946";
      masterBeat.judgementTimer = 0.95;
      engine.combo = 0;
      playErrorTone();
      return;
    }

    const dist = Math.min(masterBeat.phase, 1 - masterBeat.phase);
    const nearestBeat = masterBeat.phase > 0.5 ? (masterBeat.beatCount + 1) % 4 : masterBeat.beatCount % 4;
    const onTime = dist <= 0.28;
    const rightBeat = nearestBeat === node.targetBeat;

    if (onTime && rightBeat) {
      node.synced = true;
      node.feedbackType = "correct";
      node.feedbackTimer = 0.85;
      relayChallenge.expectedIndex += 1;
      if (relayChallenge.expectedIndex >= relayChallenge.sequence.length) {
        relayChallenge.completed = true;
        masterBeat.lastJudgement = "CHALLENGE COMPLETE! HARMONY!";
        engine.score += 500;
        setState(GameState.VICTORY);
      } else {
        masterBeat.lastJudgement = `SYNCED! (BEAT ${node.targetBeat + 1})`;
        engine.score += 200;
      }
      masterBeat.judgementColor = "#4cc9f0";
      engine.combo += 1;
      engine.successfulActivations += 1;
      playSuccessChord(node.pitchHz);
    } else {
      node.feedbackType = "incorrect";
      node.feedbackTimer = 0.85;
      masterBeat.lastJudgement = !rightBeat
        ? `WRONG BEAT! (NEED ${node.targetBeat + 1})`
        : "OFF-BEAT!";
      masterBeat.judgementColor = "#e63946";
      engine.combo = 0;
      playErrorTone();
    }
    masterBeat.judgementTimer = 0.95;
  }

  function toggleRelayNode(node) {
    node.active = !node.active;
    node.pulse = 1;
    player.swingTimer = 0.25;

    const handIndex = node.x < LOGICAL_WIDTH / 2 ? 0 : 1;
    const hand = lapHands[handIndex];
    if (hand) {
      hand.active = node.active;
    }

    tutorial.activated = true;
    if (lapHands.some((h) => h.active)) {
      tutorial.splitUsed = true;
    }

    evaluateRelaySync(node);
  }

  function getNearbyRelayNode() {
    return relayNodes.find((node) => Math.hypot(player.x - node.x, player.y - node.y) <= 105) || null;
  }

  function getClickedRelayNode(logicalX, logicalY) {
    return relayNodes.find((node) => Math.hypot(logicalX - node.x, logicalY - (node.y - 25)) <= 70) || null;
  }

  function isInsideButton(x, y, btn) {
    return x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h;
  }

  function handleCanvasClick(event) {
    const rect = canvas.getBoundingClientRect();
    const logicalX = ((event.clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
    const logicalY = ((event.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;

    if (engine.state === GameState.MENU) {
      if (isInsideButton(logicalX, logicalY, uiButtons.play)) {
        startGame(1);
      } else if (isInsideButton(logicalX, logicalY, uiButtons.instructions)) {
        setState(GameState.INSTRUCTIONS);
      } else if (isInsideButton(logicalX, logicalY, uiButtons.exit)) {
        setState(GameState.EXITED);
      }
      return;
    }

    if (engine.state === GameState.INSTRUCTIONS || engine.state === GameState.EXITED) {
      if (isInsideButton(logicalX, logicalY, uiButtons.back)) {
        setState(GameState.MENU);
      }
      return;
    }

    if (engine.state === GameState.PAUSED) {
      if (isInsideButton(logicalX, logicalY, uiButtons.resume)) {
        setState(GameState.PLAYING);
      } else if (isInsideButton(logicalX, logicalY, uiButtons.restartLevel)) {
        startGame(engine.currentLevel);
      } else if (isInsideButton(logicalX, logicalY, uiButtons.mainMenu)) {
        setState(GameState.MENU);
      }
      return;
    }

    if (engine.state === GameState.VICTORY) {
      if (isInsideButton(logicalX, logicalY, uiButtons.retry)) {
        startGame(engine.currentLevel);
      } else if (isInsideButton(logicalX, logicalY, uiButtons.nextLevel)) {
        startGame(engine.currentLevel + 1);
      }
      return;
    }

    if (engine.state === GameState.GAME_OVER) {
      if (isInsideButton(logicalX, logicalY, uiButtons.retry)) {
        startGame(engine.currentLevel);
      } else {
        startGame(engine.currentLevel);
      }
      return;
    }

    if (engine.state !== GameState.PLAYING) {
      handlePrimaryAction();
      return;
    }

    const clickedNode = getClickedRelayNode(logicalX, logicalY);
    if (clickedNode) {
      player.facing = clickedNode.x >= player.x ? 1 : -1;
      toggleRelayNode(clickedNode);
    } else {
      handlePrimaryAction();
    }
  }

  function handlePrimaryAction() {
    if (engine.state === GameState.MENU || engine.state === GameState.GAME_OVER) {
      startGame();
    } else if (engine.state === GameState.PAUSED) {
      setState(GameState.PLAYING);
    } else if (engine.state === GameState.PLAYING) {
      const target = getNearbyRelayNode() || relayNodes[engine.selectedNodeIndex];
      if (target) {
        toggleRelayNode(target);
      }
    }
  }

  function bindEvents() {
    window.addEventListener("resize", initCanvas);
    window.addEventListener("blur", clearKeys);

    canvas.addEventListener("click", handleCanvasClick);

    window.addEventListener("keydown", (event) => {
      if (event.code in keys) {
        event.preventDefault();
        keys[event.code] = true;
      }

      if (event.code === "Space" || event.code === "Enter") {
        event.preventDefault();
        handlePrimaryAction();
      } else if (event.code === "KeyP" || event.code === "Escape") {
        if (engine.state === GameState.PLAYING) {
          setState(GameState.PAUSED);
        } else if (engine.state === GameState.PAUSED) {
          setState(GameState.PLAYING);
        }
      } else if (event.code === "KeyR" && engine.state !== GameState.MENU) {
        startGame();
      } else if (event.code === "Digit1" && engine.state === GameState.PLAYING) {
        toggleRelayNode(relayNodes[0]);
      } else if (event.code === "Digit2" && engine.state === GameState.PLAYING) {
        toggleRelayNode(relayNodes[1]);
      } else if (event.code === "KeyT" && engine.state === GameState.PLAYING) {
        tutorial.visible = !tutorial.visible;
      } else if ((event.code === "KeyE" || event.code === "Tab") && engine.state === GameState.PLAYING) {
        event.preventDefault();
        engine.selectedNodeIndex = (engine.selectedNodeIndex + 1) % relayNodes.length;
      } else if (event.code === "KeyQ" && engine.state === GameState.PLAYING) {
        engine.selectedNodeIndex = (engine.selectedNodeIndex - 1 + relayNodes.length) % relayNodes.length;
      }
    });

    window.addEventListener("keyup", (event) => {
      if (event.code in keys) {
        keys[event.code] = false;
      }
    });
  }

  function overlapsAABB(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function updatePlayer(dt) {
    let dx = 0;
    let dy = 0;
    if (keys.ArrowLeft) dx -= 1;
    if (keys.ArrowRight) dx += 1;
    if (keys.ArrowUp) dy -= 1;
    if (keys.ArrowDown) dy += 1;

    player.isMoving = dx !== 0 || dy !== 0;

    if (player.isMoving) {
      tutorial.moved = true;
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;

      if (dx !== 0) {
        player.facing = dx > 0 ? 1 : -1;
      }

      // Move and resolve X-axis collisions
      player.x = Math.max(STAGE_BOUNDS.minX, Math.min(STAGE_BOUNDS.maxX, player.x + dx * player.speed * dt));
      for (const obj of solidObjects) {
        if (overlapsAABB(player.x - player.halfW, player.y - player.halfH, player.halfW * 2, player.halfH * 2, obj.x, obj.y, obj.w, obj.h)) {
          if (dx > 0) {
            player.x = obj.x - player.halfW;
          } else if (dx < 0) {
            player.x = obj.x + obj.w + player.halfW;
          }
        }
      }

      // Move and resolve Y-axis collisions
      player.y = Math.max(STAGE_BOUNDS.minY, Math.min(STAGE_BOUNDS.maxY, player.y + dy * player.speed * dt));
      for (const obj of solidObjects) {
        if (overlapsAABB(player.x - player.halfW, player.y - player.halfH, player.halfW * 2, player.halfH * 2, obj.x, obj.y, obj.w, obj.h)) {
          if (dy > 0) {
            player.y = obj.y - player.halfH;
          } else if (dy < 0) {
            player.y = obj.y + obj.h + player.halfH;
          }
        }
      }

      player.walkCycle += dt * 12;
    } else {
      player.walkCycle = 0;
    }
  }

  function update(dt) {
    engine.ambientTime += dt;

    if (engine.state !== GameState.PLAYING) {
      return;
    }

    engine.elapsedTime += dt;
    if (engine.elapsedTime >= LEVEL_TIME_LIMIT && !relayChallenge.completed) {
      setState(GameState.GAME_OVER);
      return;
    }

    // Master beat system
    masterBeat.timer += dt;
    if (masterBeat.timer >= masterBeat.beatInterval) {
      masterBeat.timer -= masterBeat.beatInterval;
      masterBeat.beatCount += 1;
      masterBeat.pulse = 1;
      playBeatTick(masterBeat.beatCount % 4 === 0);
    }
    masterBeat.phase = masterBeat.timer / masterBeat.beatInterval;
    if (masterBeat.pulse > 0) {
      masterBeat.pulse = Math.max(0, masterBeat.pulse - dt * 3.5);
    }
    if (masterBeat.judgementTimer > 0) {
      masterBeat.judgementTimer = Math.max(0, masterBeat.judgementTimer - dt);
    }

    // Update both split lap hands independently
    for (const hand of lapHands) {
      if (hand.active) {
        hand.angle = (hand.angle + hand.direction * hand.speed * dt) % (Math.PI * 2);
      }
    }

    // Update central tilting beam & fragile crystal payload physics in Level 2+
    if (engine.currentLevel >= 2) {
      const leftSynced = relayNodes.filter((n) => n.x < LOGICAL_WIDTH / 2 && n.synced).length;
      const rightSynced = relayNodes.filter((n) => n.x > LOGICAL_WIDTH / 2 && n.synced).length;
      const playerCounterBalance = ((player.x - LOGICAL_WIDTH / 2) / 500) * 0.12;
      const manualTilt = (keys.KeyD ? 0.18 : 0) - (keys.KeyA ? 0.18 : 0);
      const targetTilt = (rightSynced - leftSynced) * 0.12 + playerCounterBalance + manualTilt + Math.sin(engine.ambientTime * 1.4) * 0.04;

      tiltingBeam.angularVelocity += (targetTilt - tiltingBeam.angle) * 6 * dt;
      tiltingBeam.angularVelocity *= 0.92;
      tiltingBeam.angle += tiltingBeam.angularVelocity * dt;

      // Crystal slides along the tilted beam
      tiltingBeam.crystalVel += Math.sin(tiltingBeam.angle) * 260 * dt;
      tiltingBeam.crystalVel *= 0.97;
      tiltingBeam.crystalPos += tiltingBeam.crystalVel * dt;
      tiltingBeam.balance = tiltingBeam.crystalPos / tiltingBeam.maxCrystalPos;

      if (Math.abs(tiltingBeam.angle) > tiltingBeam.maxTilt || Math.abs(tiltingBeam.crystalPos) > tiltingBeam.maxCrystalPos) {
        setState(GameState.GAME_OVER);
      }

      // Update off-beat acoustic dampeners
      const currentBeat = masterBeat.beatCount % 4;
      for (const d of dampeners) {
        const warningBeat = (d.targetBeat + 3) % 4;
        if (currentBeat === d.targetBeat && masterBeat.phase < 0.7) {
          d.state = "active";
        } else if (currentBeat === warningBeat) {
          d.state = "warning";
        } else {
          d.state = "idle";
        }
      }
    }

    updatePlayer(dt);

    // Advance interactive tutorial steps
    if (tutorial.step === 0 && tutorial.moved) tutorial.step = 1;
    if (tutorial.step === 1 && tutorial.activated) tutorial.step = 2;
    if (tutorial.step === 2 && tutorial.splitUsed) tutorial.step = 3;

    for (const node of relayNodes) {
      if (node.pulse > 0) {
        node.pulse = Math.max(0, node.pulse - dt * 2.2);
      }
      if (node.feedbackTimer > 0) {
        node.feedbackTimer = Math.max(0, node.feedbackTimer - dt);
      }
    }
    if (player.swingTimer > 0) {
      player.swingTimer = Math.max(0, player.swingTimer - dt);
    }
  }

  function drawBackground() {
    // Deep night-sky amphitheater backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    grad.addColorStop(0, "#0b0910");
    grad.addColorStop(0.55, "#17111a");
    grad.addColorStop(1, "#120c0a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Distant amphitheater stone arches
    ctx.save();
    ctx.strokeStyle = "rgba(212, 163, 115, 0.08)";
    ctx.fillStyle = "rgba(20, 15, 22, 0.65)";
    ctx.lineWidth = 2;
    const archCount = 7;
    const archWidth = LOGICAL_WIDTH / archCount;
    for (let i = 0; i < archCount; i++) {
      const x = i * archWidth;
      ctx.beginPath();
      ctx.moveTo(x + 14, 480);
      ctx.lineTo(x + 14, 210);
      ctx.arc(x + archWidth / 2, 210, archWidth / 2 - 14, Math.PI, 0, false);
      ctx.lineTo(x + archWidth - 14, 480);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStageLights() {
    const sway = Math.sin(engine.ambientTime * 0.7) * 35;
    const beams = [
      { x: 240, targetX: 340 + sway, color: "rgba(233, 196, 106, 0.10)" },
      { x: LOGICAL_WIDTH / 2, targetX: LOGICAL_WIDTH / 2 - sway * 0.4, color: "rgba(231, 111, 81, 0.11)" },
      { x: LOGICAL_WIDTH - 240, targetX: LOGICAL_WIDTH - 340 - sway, color: "rgba(233, 196, 106, 0.10)" },
    ];

    ctx.save();
    for (const beam of beams) {
      const grad = ctx.createLinearGradient(beam.x, 0, beam.targetX, 580);
      grad.addColorStop(0, beam.color);
      grad.addColorStop(1, "rgba(233, 196, 106, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(beam.x - 18, 0);
      ctx.lineTo(beam.x + 18, 0);
      ctx.lineTo(beam.targetX + 170, 580);
      ctx.lineTo(beam.targetX - 170, 580);
      ctx.closePath();
      ctx.fill();

      // Overhead light fixture
      ctx.fillStyle = "#2b211c";
      ctx.fillRect(beam.x - 16, 0, 32, 14);
      ctx.beginPath();
      ctx.arc(beam.x, 14, 7, 0, Math.PI);
      ctx.fillStyle = "#e9c46a";
      ctx.fill();
    }
    ctx.restore();
  }

  function drawWoodenPlatforms() {
    const tiers = [
      { x: 80, y: 590, w: 1120, h: 130, topColor: "#4a2c1d", frontColor: "#2d1a11" },
      { x: 190, y: 525, w: 900, h: 65, topColor: "#5c3724", frontColor: "#382115" },
      { x: 350, y: 470, w: 580, h: 55, topColor: "#6e422b", frontColor: "#432719" },
    ];

    ctx.save();
    for (const tier of tiers) {
      // Platform front face
      ctx.fillStyle = tier.frontColor;
      ctx.fillRect(tier.x, tier.y + 14, tier.w, tier.h - 14);

      // Platform top deck
      ctx.fillStyle = tier.topColor;
      ctx.fillRect(tier.x - 8, tier.y, tier.w + 16, 16);

      // Warm rim highlight
      ctx.fillStyle = "rgba(233, 196, 106, 0.28)";
      ctx.fillRect(tier.x - 8, tier.y, tier.w + 16, 2);

      // Plank seams
      ctx.strokeStyle = "rgba(18, 10, 6, 0.45)";
      ctx.lineWidth = 1.5;
      const plankStep = 70;
      for (let px = tier.x + plankStep; px < tier.x + tier.w; px += plankStep) {
        ctx.beginPath();
        ctx.moveTo(px, tier.y + 16);
        ctx.lineTo(px, tier.y + tier.h);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawMarimba(x, y, scale, flip = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);

    // Frame legs
    ctx.fillStyle = "#2b1810";
    ctx.fillRect(-115, 16, 10, 56);
    ctx.fillRect(105, 16, 10, 56);
    ctx.fillRect(-122, 12, 244, 10);

    // Brass resonator tubes
    const barCount = 11;
    for (let i = 0; i < barCount; i++) {
      const bx = -102 + i * 19;
      const tubeLen = 46 - i * 2.4;
      ctx.fillStyle = "#b58342";
      ctx.fillRect(bx + 3, 22, 9, tubeLen);
      ctx.fillStyle = "rgba(255, 232, 179, 0.35)";
      ctx.fillRect(bx + 4, 22, 2, tubeLen);
    }

    // Rosewood tone bars
    for (let i = 0; i < barCount; i++) {
      const bx = -105 + i * 19;
      const barH = 14;
      ctx.fillStyle = i % 2 === 0 ? "#8c3b2b" : "#a44a36";
      ctx.fillRect(bx, 0, 15, barH);
      ctx.fillStyle = "rgba(245, 239, 230, 0.25)";
      ctx.fillRect(bx + 1, 1, 13, 2);
    }

    ctx.restore();
  }

  function drawMusicalDecorations() {
    ctx.save();
    // Floating golden dust motes
    for (const mote of motes) {
      const yOffset = Math.sin(engine.ambientTime * 1.1 + mote.phase) * 10;
      const alpha = 0.25 + 0.25 * Math.sin(engine.ambientTime * 1.8 + mote.phase);
      ctx.beginPath();
      ctx.arc(mote.x, mote.y + yOffset, mote.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(233, 196, 106, ${alpha.toFixed(2)})`;
      ctx.fill();
    }

    // Subtle decorative musical notes near the upper corners
    const notes = [
      { x: 115, y: 150, symbol: "♪", phase: 0 },
      { x: 165, y: 115, symbol: "♫", phase: 1.4 },
      { x: LOGICAL_WIDTH - 120, y: 145, symbol: "♫", phase: 2.2 },
      { x: LOGICAL_WIDTH - 170, y: 110, symbol: "♪", phase: 0.7 },
    ];
    ctx.font = "600 26px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const note of notes) {
      const floatY = Math.sin(engine.ambientTime * 1.3 + note.phase) * 6;
      ctx.fillStyle = "rgba(212, 163, 115, 0.35)";
      ctx.fillText(note.symbol, note.x, note.y + floatY);
    }
    ctx.restore();
  }

  function drawChronographDial(cx, cy, radius) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer brass bezel
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(212, 163, 115, 0.45)";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Tick marks
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const inner = i % 3 === 0 ? radius - 18 : radius - 10;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * (radius - 2), Math.sin(angle) * (radius - 2));
      ctx.strokeStyle = i % 3 === 0 ? "#e9c46a" : "rgba(245, 239, 230, 0.35)";
      ctx.lineWidth = i % 3 === 0 ? 3 : 1.5;
      ctx.stroke();
    }

    // Split lap hands (each with independent position, movement, and activation state)
    for (const hand of lapHands) {
      ctx.save();
      ctx.rotate(hand.angle - Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(radius - 22, 0);
      ctx.strokeStyle = hand.color;
      ctx.globalAlpha = hand.active ? 1 : 0.45;
      ctx.lineWidth = hand.active ? 3.5 : 2;
      if (!hand.active) {
        ctx.setLineDash([6, 4]);
      }
      ctx.stroke();

      // Tip marker
      ctx.beginPath();
      ctx.arc(radius - 22, 0, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = hand.color;
      ctx.fill();
      ctx.restore();
    }

    // Center pin
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#e9c46a";
    ctx.fill();

    ctx.restore();
  }

  function drawBeatIndicator() {
    const cx = LOGICAL_WIDTH / 2;
    const y = 84;
    const activeBeat = masterBeat.beatCount % 4;

    ctx.save();
    for (let i = 0; i < 4; i++) {
      const px = cx + (i - 1.5) * 30;
      const isCurrent = i === activeBeat;
      const radius = isCurrent ? 7 + masterBeat.pulse * 3 : 5;

      ctx.beginPath();
      ctx.arc(px, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isCurrent ? (i === 0 ? "#e76f51" : "#e9c46a") : "rgba(245, 239, 230, 0.22)";
      ctx.fill();
    }

    if (masterBeat.judgementTimer > 0) {
      ctx.globalAlpha = Math.min(1, masterBeat.judgementTimer * 2);
      ctx.textAlign = "center";
      ctx.font = "700 20px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = masterBeat.judgementColor;
      ctx.fillText(masterBeat.lastJudgement, cx, 120);
    }
    ctx.restore();
  }

  function drawSyncProgress() {
    const syncedCount = relayNodes.filter((n) => n.synced).length;
    const total = relayNodes.length;
    const barW = 220;
    const barH = 10;
    const x = LOGICAL_WIDTH / 2 - barW / 2;
    const y = 138;

    ctx.save();
    ctx.fillStyle = "rgba(245, 239, 230, 0.15)";
    ctx.fillRect(x, y, barW, barH);

    ctx.fillStyle = syncedCount === total ? "#4cc9f0" : "#e9c46a";
    ctx.fillRect(x, y, (barW * syncedCount) / total, barH);

    ctx.textAlign = "center";
    ctx.font = "600 12px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#f5efe6";
    ctx.fillText(`RELAY SYNC: ${syncedCount}/${total}`, LOGICAL_WIDTH / 2, y + 24);

    // Per-node sequence progress (supports any number of relay nodes)
    ctx.font = "600 11px 'Segoe UI', system-ui, sans-serif";
    const spacing = 120;
    const startX = LOGICAL_WIDTH / 2 - ((total - 1) * spacing) / 2;
    for (let i = 0; i < total; i++) {
      const n = relayNodes[i];
      const isNext = i === relayChallenge.expectedIndex;
      const status = n.synced
        ? `${n.label}: SYNCED`
        : isNext
        ? `${i + 1}. ${n.label} (BEAT ${n.targetBeat + 1})`
        : `${i + 1}. ${n.label} (LOCKED)`;
      ctx.fillStyle = n.synced ? n.color : isNext ? "#e9c46a" : "rgba(245, 239, 230, 0.45)";
      ctx.fillText(status, startX + i * spacing, y + 42);
    }
    ctx.restore();
  }

  function drawHUD() {
    ctx.fillStyle = "#e9c46a";
    ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`LEVEL ${engine.currentLevel}`, 36, 36);

    ctx.fillStyle = "#f5efe6";
    ctx.font = "600 18px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(`SCORE: ${engine.score}`, 36, 60);

    const timeLeft = Math.max(0, LEVEL_TIME_LIMIT - engine.elapsedTime);
    ctx.textAlign = "center";
    ctx.fillStyle = timeLeft <= 10 ? "#e63946" : "#d4a373";
    ctx.fillText(`TIME: ${timeLeft.toFixed(1)}s`, LOGICAL_WIDTH / 2, 46);

    ctx.textAlign = "right";
    ctx.fillStyle = "#f5efe6";
    ctx.fillText(`STATUS: ${engine.state}`, LOGICAL_WIDTH - 36, 36);
    ctx.fillStyle = "#4cc9f0";
    ctx.fillText(`COMBO: ${engine.combo}x  |  ACT: ${engine.successfulActivations}`, LOGICAL_WIDTH - 36, 60);

    // Crystal balance meter, beam tilt indicator, and acoustic dampener warning (Level 2+)
    if (engine.currentLevel >= 2) {
      const bx = LOGICAL_WIDTH - 236;
      const by = 82;
      const bw = 200;
      const bh = 8;

      ctx.textAlign = "right";
      ctx.font = "600 12px 'Segoe UI', system-ui, sans-serif";
      const tiltDeg = ((tiltingBeam.angle * 180) / Math.PI).toFixed(1);
      ctx.fillStyle = Math.abs(tiltingBeam.balance) > 0.7 ? "#e63946" : "#e9c46a";
      ctx.fillText(`CRYSTAL BALANCE   TILT: ${tiltDeg}°`, LOGICAL_WIDTH - 36, by - 4);

      ctx.fillStyle = "rgba(245, 239, 230, 0.18)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = "rgba(76, 201, 240, 0.45)";
      ctx.fillRect(bx + bw / 2 - 14, by, 28, bh);

      const markerX = bx + bw / 2 + tiltingBeam.balance * (bw / 2 - 6);
      ctx.fillStyle = Math.abs(tiltingBeam.balance) > 0.7 ? "#e63946" : "#4cc9f0";
      ctx.fillRect(markerX - 4, by - 2, 8, bh + 4);

      const hasActive = dampeners.some((d) => d.state === "active");
      const hasWarning = dampeners.some((d) => d.state === "warning");
      ctx.fillStyle = hasActive ? "#e63946" : hasWarning ? "#e9c46a" : "#80ed99";
      const dampText = hasActive ? "DAMPENER: ACTIVE!" : hasWarning ? "DAMPENER: WARNING!" : "DAMPENER: CLEAR";
      ctx.fillText(dampText, LOGICAL_WIDTH - 36, by + 26);
    }
  }

  function drawButton(btn, bgColor, textColor) {
    ctx.save();
    ctx.fillStyle = bgColor;
    ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
    ctx.strokeStyle = "#e9c46a";
    ctx.lineWidth = 2;
    ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

    ctx.textAlign = "center";
    ctx.font = "700 16px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = textColor;
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + 30);
    ctx.restore();
  }

  function drawVictoryScreen() {
    drawOverlay(
      `LEVEL ${engine.currentLevel} VICTORY!`,
      `Score: ${engine.score}  |  Activations: ${engine.successfulActivations}`
    );
    drawButton(uiButtons.retry, "#2b1d19", "#f5efe6");
    if (engine.currentLevel === 1) {
      drawButton(uiButtons.nextLevel, "#4cc9f0", "#0e0b0a");
    }
  }

  function drawMainMenu() {
    drawOverlay("MARIMBA CHRONOGRAPH", "Synchronize the Percussion Amphitheater");
    drawButton(uiButtons.play, "#4cc9f0", "#0e0b0a");
    drawButton(uiButtons.instructions, "#2b1d19", "#f5efe6");
    drawButton(uiButtons.exit, "#2b1d19", "#e63946");
  }

  function drawInstructionsScreen() {
    drawOverlay("INSTRUCTIONS", "");
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "400 18px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#f5efe6";
    const lines = [
      "• Move: Arrow Keys (← ↑ ↓ →)   |   Switch Node: Q / E / Tab",
      "• Activate Relay: Space / Enter / Click Node",
      "• Split Lap-Hands: 1 / 2   |   Tilt Beam (Lvl 2): A / D",
      "• Sync nodes in sequence on their target beats & avoid red dampeners!",
    ];
    lines.forEach((line, i) => {
      ctx.fillText(line, LOGICAL_WIDTH / 2, 345 + i * 34);
    });
    ctx.restore();
    drawButton(uiButtons.back, "#2b1d19", "#f5efe6");
  }

  function drawPauseScreen() {
    drawOverlay("PAUSED", `Level ${engine.currentLevel}  |  Score: ${engine.score}`);
    drawButton(uiButtons.resume, "#4cc9f0", "#0e0b0a");
    drawButton(uiButtons.restartLevel, "#2b1d19", "#f5efe6");
    drawButton(uiButtons.mainMenu, "#2b1d19", "#e9c46a");
  }

  function drawOverlay(title, subtitle) {
    ctx.fillStyle = "rgba(14, 11, 10, 0.72)";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    ctx.textAlign = "center";
    ctx.fillStyle = "#e9c46a";
    ctx.font = "700 54px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(title, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 - 20);

    ctx.fillStyle = "#f5efe6";
    ctx.font = "400 22px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(subtitle, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 34);
  }

  function drawPlayer() {
    const bob = player.isMoving ? Math.abs(Math.sin(player.walkCycle)) * 5 : 0;
    const legSwing = player.isMoving ? Math.sin(player.walkCycle) * 7 : 0;

    ctx.save();
    ctx.translate(player.x, player.y);

    // Stage shadow
    ctx.beginPath();
    ctx.ellipse(0, 4, 22, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fill();

    ctx.scale(player.facing, 1);

    // Legs
    ctx.strokeStyle = "#1f1410";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-6, -16 - bob);
    ctx.lineTo(-6 - legSwing, 0);
    ctx.moveTo(6, -16 - bob);
    ctx.lineTo(6 + legSwing, 0);
    ctx.stroke();

    // Adventure tunic / cloak
    ctx.fillStyle = "#c85a32";
    ctx.beginPath();
    ctx.moveTo(-16, -14 - bob);
    ctx.lineTo(16, -14 - bob);
    ctx.lineTo(12, -44 - bob);
    ctx.lineTo(-12, -44 - bob);
    ctx.closePath();
    ctx.fill();

    // Brass belt
    ctx.fillStyle = "#e9c46a";
    ctx.fillRect(-13, -24 - bob, 26, 4);

    // Head
    ctx.beginPath();
    ctx.arc(0, -56 - bob, 13, 0, Math.PI * 2);
    ctx.fillStyle = "#f2ccb0";
    ctx.fill();

    // Maestro cap & plume
    ctx.fillStyle = "#2b1d19";
    ctx.beginPath();
    ctx.arc(0, -61 - bob, 14, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(-15, -62 - bob, 32, 4);
    ctx.beginPath();
    ctx.moveTo(-8, -72 - bob);
    ctx.quadraticCurveTo(-20, -82 - bob, -14, -66 - bob);
    ctx.fillStyle = "#e9c46a";
    ctx.fill();

    // Mallet held in hand
    ctx.save();
    ctx.translate(12, -32 - bob);
    const swingAngle = player.swingTimer > 0 ? Math.sin((player.swingTimer / 0.25) * Math.PI) * 0.85 : 0;
    ctx.rotate(-0.45 + swingAngle + (player.isMoving ? Math.sin(player.walkCycle) * 0.15 : 0));
    ctx.strokeStyle = "#d4a373";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(22, -16);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(24, -17, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#e9c46a";
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  function drawRelayNode(node, isNearby) {
    const isTargetBeat = masterBeat.beatCount % 4 === node.targetBeat;
    const beatBoost = isTargetBeat ? masterBeat.pulse * 8 : 0;

    ctx.save();
    ctx.translate(node.x, node.y - 48);

    // Glowing aura when synced, active, or on its target beat
    if (node.synced || node.active || isTargetBeat) {
      const auraRadius = 32 + beatBoost + node.pulse * 14;
      const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, auraRadius);
      aura.addColorStop(0, node.color);
      aura.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.globalAlpha = node.synced ? 0.5 : isTargetBeat ? 0.35 : 0.22;
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, auraRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Outer status ring
    const ringRadius = 20 + (node.active ? Math.sin(engine.ambientTime * 4) * 2.5 : 0) + beatBoost * 0.5 + node.pulse * 12;
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
    ctx.strokeStyle = node.active ? node.color : "rgba(245, 239, 230, 0.25)";
    ctx.lineWidth = node.active ? 3 : 1.5;
    ctx.stroke();

    // Node core orb
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = node.active ? node.color : "#2a201b";
    ctx.fill();
    ctx.strokeStyle = node.color;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Status label with staggered target beat
    ctx.textAlign = "center";
    ctx.font = "700 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = node.synced ? "#4cc9f0" : node.active ? node.color : "rgba(245, 239, 230, 0.55)";
    const syncTag = node.synced ? "SYNCED" : `BEAT ${node.targetBeat + 1}`;
    ctx.fillText(`${node.label} • ${syncTag}`, 0, -28);

    // Visual feedback ring on correct/incorrect activation
    if (node.feedbackTimer > 0) {
      ctx.beginPath();
      ctx.arc(0, 0, 26 + (1 - node.feedbackTimer) * 18, 0, Math.PI * 2);
      ctx.strokeStyle = node.feedbackType === "correct" ? "#4cc9f0" : "#e63946";
      ctx.lineWidth = 3;
      ctx.globalAlpha = Math.min(1, node.feedbackTimer * 1.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (isNearby && engine.state === GameState.PLAYING) {
      ctx.font = "600 12px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "#e9c46a";
      ctx.fillText("Press Space", 0, 34);
    }

    ctx.restore();
  }

  function drawRelayConnections() {
    ctx.save();
    for (const node of relayNodes) {
      ctx.beginPath();
      ctx.moveTo(node.x, node.y - 48);
      ctx.quadraticCurveTo(LOGICAL_WIDTH / 2, 340, LOGICAL_WIDTH / 2, 290);
      ctx.strokeStyle = node.synced ? node.color : "rgba(212, 163, 115, 0.22)";
      ctx.lineWidth = node.synced ? 2.5 + masterBeat.pulse * 2 : 1.5;
      if (!node.synced) {
        ctx.setLineDash([6, 6]);
      }
      ctx.globalAlpha = node.synced ? 0.55 + masterBeat.pulse * 0.35 : 0.7;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTutorial() {
    if (!tutorial.visible) return;

    const current = tutorial.steps[tutorial.step];
    const boxW = 420;
    const boxH = 74;
    const x = 32;
    const y = 72;

    ctx.save();
    ctx.fillStyle = "rgba(18, 13, 11, 0.85)";
    ctx.fillRect(x, y, boxW, boxH);
    ctx.strokeStyle = "rgba(233, 196, 106, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, boxW, boxH);

    ctx.textAlign = "left";
    ctx.font = "700 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#e9c46a";
    ctx.fillText(`TUTORIAL ${current.title}   (Press T to hide)`, x + 14, y + 24);

    ctx.font = "400 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#f5efe6";
    ctx.fillText(current.text, x + 14, y + 48);
    ctx.restore();
  }

  function drawLevel1Hints() {
    const allSynced = relayNodes.every((n) => n.synced);
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "600 14px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = allSynced ? "#4cc9f0" : "rgba(245, 239, 230, 0.75)";
    const text = allSynced
      ? `LEVEL ${engine.currentLevel} COMPLETE! HARMONY ACHIEVED!`
      : engine.currentLevel === 1
      ? "LEVEL 1  |  Move: Arrow Keys  |  Activate: Space or Click  |  Match C4 on Beat 1 & G4 on Beat 3"
      : "LEVEL 2  |  Move: Arrows  |  Switch Node: Q/E/Tab  |  Activate: Space/Click  |  Tilt Beam: A/D";
    ctx.fillText(text, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT - 22);
    ctx.restore();
  }

  function drawDampeners() {
    if (engine.currentLevel < 2) return;

    ctx.save();
    for (const d of dampeners) {
      if (d.state === "idle") continue;

      ctx.beginPath();
      ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
      if (d.state === "warning") {
        ctx.strokeStyle = "rgba(233, 196, 106, 0.75)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = "center";
        ctx.font = "700 14px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "#e9c46a";
        ctx.fillText("! DAMPENER !", d.x, d.y - d.radius - 8);
      } else if (d.state === "active") {
        ctx.fillStyle = "rgba(230, 57, 70, 0.25)";
        ctx.fill();
        ctx.strokeStyle = "#e63946";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawTiltingBeam() {
    if (engine.currentLevel < 2) return;

    ctx.save();
    ctx.translate(tiltingBeam.x, tiltingBeam.y);

    // Fulcrum stand
    ctx.fillStyle = "#382115";
    ctx.beginPath();
    ctx.moveTo(-18, 45);
    ctx.lineTo(18, 45);
    ctx.lineTo(0, 4);
    ctx.closePath();
    ctx.fill();

    // Tilting wooden & brass beam
    ctx.rotate(tiltingBeam.angle);
    ctx.fillStyle = "#6e422b";
    ctx.fillRect(-tiltingBeam.width / 2, -6, tiltingBeam.width, 12);
    ctx.strokeStyle = "#e9c46a";
    ctx.lineWidth = 2;
    ctx.strokeRect(-tiltingBeam.width / 2, -6, tiltingBeam.width, 12);

    // Center balance zone marker
    ctx.fillStyle = "rgba(76, 201, 240, 0.35)";
    ctx.fillRect(-20, -6, 40, 12);

    // Fragile crystal payload
    const cx = tiltingBeam.crystalPos;
    const danger = Math.abs(tiltingBeam.balance) > 0.7;
    ctx.beginPath();
    ctx.moveTo(cx, -38);
    ctx.lineTo(cx + 14, -18);
    ctx.lineTo(cx, -6);
    ctx.lineTo(cx - 14, -18);
    ctx.closePath();
    ctx.fillStyle = danger ? "#e63946" : "#4cc9f0";
    ctx.fill();
    ctx.strokeStyle = "#f5efe6";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
  }

  function render() {
    drawBackground();
    drawStageLights();
    drawWoodenPlatforms();
    drawDampeners();
    for (const node of relayNodes) {
      drawMarimba(node.x, node.y, engine.currentLevel >= 2 ? 0.78 : 0.9, node.x > LOGICAL_WIDTH / 2);
    }
    drawTiltingBeam();
    drawRelayConnections();

    const nearby = getNearbyRelayNode();
    for (const node of relayNodes) {
      drawRelayNode(node, nearby === node);
    }

    drawMusicalDecorations();

    if (engine.state === GameState.MENU) {
      drawChronographDial(LOGICAL_WIDTH / 2, 290, 155);
      drawPlayer();
      drawMainMenu();
      return;
    }

    if (engine.state === GameState.INSTRUCTIONS) {
      drawChronographDial(LOGICAL_WIDTH / 2, 290, 155);
      drawInstructionsScreen();
      return;
    }

    if (engine.state === GameState.EXITED) {
      drawOverlay("THANKS FOR PLAYING", "Click Back to return to the Main Menu");
      drawButton(uiButtons.back, "#2b1d19", "#f5efe6");
      return;
    }

    drawChronographDial(LOGICAL_WIDTH / 2, 290, 155);
    drawPlayer();
    drawHUD();
    drawBeatIndicator();
    drawSyncProgress();
    drawTutorial();
    drawLevel1Hints();

    if (engine.state === GameState.PAUSED) {
      drawPauseScreen();
    } else if (engine.state === GameState.VICTORY) {
      drawVictoryScreen();
    } else if (engine.state === GameState.GAME_OVER) {
      drawOverlay("TIME UP — TRY AGAIN", `Final Score: ${engine.score}  |  Press Space or Click to retry`);
    }
  }

  function gameLoop(timestamp) {
    if (!engine.lastTimestamp) {
      engine.lastTimestamp = timestamp;
    }
    // Cap delta time to 100ms to avoid large jumps when switching tabs
    const dt = Math.min((timestamp - engine.lastTimestamp) / 1000, 0.1);
    engine.lastTimestamp = timestamp;

    update(dt);
    render();

    requestAnimationFrame(gameLoop);
  }

  function init() {
    initCanvas();
    bindEvents();
    requestAnimationFrame(gameLoop);
  }

  init();
})();
