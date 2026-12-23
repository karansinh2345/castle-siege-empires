/* main.js -- Phaser game boot.
 * KYA KARTA HAI: Phaser.Game banata hai (full-window canvas, pixel-art mode ON) aur GameScene chalata hai.
 * KAISE KAAM KARTA HAI: pixelArt:true = textures blur nahi hote (crisp pixels); Scale.RESIZE = window ke saath canvas bada hota hai. */
window.game = new Phaser.Game({   // window.game = console se debug ke liye (game.scene.getScene('GameScene'))
  type: Phaser.AUTO,
  parent: document.body,
  backgroundColor: '#16241a',
  pixelArt: true,                       // false karoge to sprites blur honge
  roundPixels: true,
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  scene: [MenuScene, GameScene, BattleScene, OverworldScene],   // MenuScene pehle (DOM menu); GameScene = village, BattleScene = 4-castle
  fps: GKMobile.bootFps(),                          // Battery saver ON ho to 30 fps limit (settings localStorage se)
  input: { activePointers: 3 }                    // multi-touch (joystick + button saath)
});
GKUI.init(window.game);                           // DOM menu/HUD banao
GKCamp.init();                                    // Campaign screens (Trade/Recruit/Party modal)
GKOW.init(window.game);                           // Campaign overworld ka DOM HUD (minimap, clock, settlement menu)
if (/#explore/.test(location.hash)) setTimeout(() => GKUI.startExplore(), 300);   // (Phaser boot sync ho sakta hai, isliye 'ready' event nahi -- thoda ruk ke)   // dev shortcut: index.html#explore = menu chhod ke seedha Open World
if (/#campaign/.test(location.hash)) setTimeout(() => GKUI.startCampaign(), 300);   // dev shortcut: index.html#campaign@x,y,debug = menu chhod ke seedha Overworld (x,y = cell, debug = F3 overlay on)
if (/#battle/.test(location.hash)) setTimeout(() => GKUI.startBattle(), 300);   // dev shortcut: index.html#battle = menu chhod ke seedha Battle (default Spanish vs random)
// end of main.js
