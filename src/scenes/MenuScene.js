/* MenuScene.js -- khaali scene: sirf DOM menu dikhata hai (GKUI). Koi texture load nahi => menu par RAM ~0.
 * KAISE: create() mein GKUI.showMenu(); menu ke buttons BattleScene / GameScene start karte hain. */
class MenuScene extends Phaser.Scene {
  constructor() { super('MenuScene'); }
  create() { this.cameras.main.setBackgroundColor('#0d140c'); GKUI.showMenu(); window.GKMenuReady = true; window.dispatchEvent(new Event('gk-menu-ready')); }   // FIX (dev-hash race): main.js ke #battle/#campaign/#explore shortcuts isi event ke BAAD scene start karte hain (pehle 300 ms timer: slow boot par showMenu() baad mein chal ke menu upar laa deta tha)
}
// end of MenuScene.js
