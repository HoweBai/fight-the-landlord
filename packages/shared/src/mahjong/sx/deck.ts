/** 山西麻将牌堆：复用 136 张（万/筒/条 + 风 + 箭），发牌 4×13 + 84。 */
import { dealTdh, createTdhDeck, TDH_DEAL_SIZE, TDH_SEATS, TDH_WALL_SIZE, TDH_WALL_AFTER_DEAL } from '../tdh/deck';

export const SX_DEAL_SIZE = TDH_DEAL_SIZE;
export const SX_SEATS = TDH_SEATS;
export const SX_WALL_SIZE = TDH_WALL_SIZE;
export const SX_WALL_AFTER_DEAL = TDH_WALL_AFTER_DEAL;
export const createSxDeck = createTdhDeck;
export const dealSx = dealTdh;
