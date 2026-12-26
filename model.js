// The room the phone app draws: yours once you load it, or else a made-up one.
import * as sample from './sample.js';
import { buildRoom, paintRoom, savedRoom } from './my-room.js';

const mine = savedRoom();
export const ORDER = sample.ORDER;
export const ROOM = mine?.room ?? sample.ROOM;
export const LAMPS = mine?.lamps ?? sample.LAMPS;
export const build = () => (mine ? buildRoom(mine) : sample.build());
export const paintTexture = () => (mine ? paintRoom(mine) : sample.paintTexture());
