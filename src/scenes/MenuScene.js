/* MenuScene.js -- khaali scene: sirf DOM menu dikhata hai (GKUI). Koi texture load nahi => menu par RAM ~0.
 * KAISE: create() mein GKUI.showMenu(); menu ke buttons BattleScene / GameScene start karte hain. */
class MenuScene extends Phaser.Scene {
  constructor() { super('MenuScene'); }
  create() { this.cameras.main.setBackgroundColor('#0d140c'); GKUI.showMenu(); }
}
// end of MenuScene.js
