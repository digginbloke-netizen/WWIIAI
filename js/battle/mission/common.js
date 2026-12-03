// Constants shared by the mission modules.
import { ASSET_TYPES } from '../../campaign/data.js';

// default class mix for German garrisons and Allied line squads
export const MIX = ['rifleman', 'rifleman', 'assault', 'rifleman', 'support', 'assault'];
// where the Rangers walk relative to the player when following (x, z offsets in metres)
export const SLOTS = [[-2.6, 3.2], [2.6, 3.2], [-4.2, 6.5], [4.2, 6.5], [0, 8], [-5, 9], [5, 9], [0, 11]];
// beyond this distance (unless the graphics preset says otherwise) AI runs at a reduced rate and isn't drawn
export const FAR = 380;

export const SUB_LABEL = { hall: 'Factory hall', boiler: 'Boiler house', generator: 'Generator station', loco: 'Locomotive', signal: 'Signal tower', storage: 'Fuel storage tank', pump: 'Pump house' };
export const assetLabel = (a) => (a.sub ? SUB_LABEL[a.type] : ASSET_TYPES[a.type].label);
