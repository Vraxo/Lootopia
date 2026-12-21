import { GameServer } from './gameServer';
import { createStaticServer } from './static';

const port = Number(process.env.PORT ?? 4173);
let game: GameServer;
const http = createStaticServer(() => game.roomCount());
game = new GameServer(http);

http.listen(port, '0.0.0.0', () =>
  console.log(`Lootopia server ready on http://0.0.0.0:${port} (WebSocket /play)`),
);
