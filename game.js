(() => {
  "use strict";

  // Logical 16:9 canvas dimensions
  const LOGICAL_WIDTH = 1280;
  const LOGICAL_HEIGHT = 720;

  const GameState = Object.freeze({
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAME_OVER: "GAME_OVER",
  });

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const engine = {
    state: GameState.MENU,
    lastTimestamp: 0,
    elapsedTime: 0,
    score: 0,
    combo: 0,
    dialAngle: 0,
    dpr: 1,
  };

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

  function startGame() {
    engine.elapsedTime = 0;
    engine.score = 0;
    engine.combo = 0;
    engine.dialAngle = 0;
    setState(GameState.PLAYING);
  }

  function handlePrimaryAction() {
    if (engine.state === GameState.MENU || engine.state === GameState.GAME_OVER) {
      startGame();
    } else if (engine.state === GameState.PAUSED) {
      setState(GameState.PLAYING);
    }
  }

  function bindEvents() {
    window.addEventListener("resize", initCanvas);

    canvas.addEventListener("click", handlePrimaryAction);

    window.addEventListener("keydown", (event) => {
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
      }
    });
  }

  function update(dt) {
    if (engine.state !== GameState.PLAYING) {
      return;
    }

    engine.elapsedTime += dt;
    // Rotate chronograph hand (1 full revolution every 4 seconds)
    engine.dialAngle = (engine.dialAngle + (Math.PI * 2 * dt) / 4) % (Math.PI * 2);
  }

  function drawBackground() {
    const grad = ctx.createRadialGradient(
      LOGICAL_WIDTH / 2,
      LOGICAL_HEIGHT / 2,
      80,
      LOGICAL_WIDTH / 2,
      LOGICAL_HEIGHT / 2,
      LOGICAL_WIDTH * 0.7
    );
    grad.addColorStop(0, "#241b16");
    grad.addColorStop(1, "#120d0b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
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

    // Sweeping chronograph hand
    ctx.save();
    ctx.rotate(engine.dialAngle - Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(radius - 22, 0);
    ctx.strokeStyle = "#e76f51";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    // Center pin
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#e9c46a";
    ctx.fill();

    ctx.restore();
  }

  function drawHUD() {
    ctx.fillStyle = "#f5efe6";
    ctx.font = "600 20px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`SCORE: ${engine.score}`, 36, 46);

    ctx.textAlign = "center";
    ctx.fillStyle = "#d4a373";
    ctx.fillText(`TIME: ${engine.elapsedTime.toFixed(1)}s`, LOGICAL_WIDTH / 2, 46);

    ctx.textAlign = "right";
    ctx.fillStyle = "#f5efe6";
    ctx.fillText(`COMBO: ${engine.combo}x`, LOGICAL_WIDTH - 36, 46);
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

  function render() {
    drawBackground();

    if (engine.state === GameState.MENU) {
      drawChronographDial(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2, 190);
      drawOverlay("MARIMBA CHRONOGRAPH", "Click or press Space to start");
      return;
    }

    drawChronographDial(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2, 190);
    drawHUD();

    if (engine.state === GameState.PAUSED) {
      drawOverlay("PAUSED", "Press P / Esc to resume  |  R to restart");
    } else if (engine.state === GameState.GAME_OVER) {
      drawOverlay("GAME OVER", `Final Score: ${engine.score}  |  Press Space or Click to retry`);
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
