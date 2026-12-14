import { CAFE_CHAIR } from '../data/storeRoom';
import type { SpriteMeta } from './assets';

/**
 * Size and anchor of PNG sprites, per asset ID. Only used when a PNG exists.
 * h = height on screen in world px (a tile is 64×32), anchor = the point of the image that sits on the
 * object's position ([0.5, 1] = bottom centre). Tweak these when real art arrives.
 */
/** All the food truck pictures have the same shape (the big serving window, mirrored to face the customers). */
const TRUCK_META: SpriteMeta = { h: 150, anchor: [0.5, 0.82], dx: 6, dy: -4 };

/** Height of the ground point of a car picture (share of the picture, from the top). */
const CAR_AY = 0.8;

export const SPRITE_META: Record<string, SpriteMeta> = {
  prop_tree_a: { h: 82, anchor: [0.5, 0.894] },
  prop_tree_b: { h: 77, anchor: [0.5, 0.864] },
  prop_tree_c: { h: 67, anchor: [0.5, 0.900] },
  prop_palm: { h: 88, anchor: [0.5, 0.868] },
  prop_bush: { h: 30, anchor: [0.5, 0.85] },
  prop_flowers: { h: 22, anchor: [0.5, 0.8] },
  prop_bench: { h: 34, anchor: [0.5, 0.8] },
  prop_lamp: { h: 80, anchor: [0.5, 0.948] },
  prop_fence_post: { h: 34, anchor: [0.04, 0.52] },
  prop_mailbox: { h: 35, anchor: [0.5, 0.932] },
  prop_parasol: { h: 62, anchor: [0.5, 0.92] },
  prop_boat: { h: 50, anchor: [0.5, 0.75] },
  prop_sandcastle: { h: 30, anchor: [0.5, 0.844] },
  prop_beachball: { h: 16, anchor: [0.5, 0.85] },
  prop_ball: { h: 14, anchor: [0.5, 0.85] },
  prop_flagpole: { h: 110, anchor: [0.5, 0.98] },
  prop_bike_rack: { h: 46, anchor: [0.5, 0.85] },
  prop_duck: { h: 16, anchor: [0.5, 0.8] },
  prop_car_a: { h: 44, anchor: [0.5, 0.75] },
  // the food truck pictures (one per colour; the same shape, so the same size) and its bistro table and bar stools
  stand_truck_lemon: TRUCK_META,
  stand_truck_mint: TRUCK_META,
  stand_truck_berry: TRUCK_META,
  stand_truck_sky: TRUCK_META,
  stand_truck_retro: TRUCK_META,
  stand_truck_lilac: TRUCK_META,
  stand_truck_bistro: { h: 26, anchor: [0.5, 0.94] },
  stand_truck_stool_a: { h: 24, anchor: [0.5, 0.94] },
  stand_truck_stool_b: { h: 24, anchor: [0.5, 0.94] },
  // drawn cars: one scale for all, the front picture drives to the lower right, the back one to the upper left
  // one and a half times the first size; the anchor is the middle of the four wheels (the car stands in the middle of its lane)
  prop_car_a_front: { h: 79.2, anchor: [0.5, CAR_AY] },
  prop_car_b_front: { h: 75.9, anchor: [0.5, CAR_AY] },
  prop_car_c_front: { h: 74.8, anchor: [0.5, CAR_AY] },
  prop_car_d_front: { h: 76.8, anchor: [0.5, CAR_AY] },
  prop_van_front: { h: 84.0, anchor: [0.5, CAR_AY] },
  prop_car_a_back: { h: 76.3, anchor: [0.5, CAR_AY] },
  prop_car_b_back: { h: 73.9, anchor: [0.5, CAR_AY] },
  prop_car_c_back: { h: 72.0, anchor: [0.5, CAR_AY] },
  prop_car_d_back: { h: 74.8, anchor: [0.5, CAR_AY] },
  prop_van_back: { h: 79.2, anchor: [0.5, CAR_AY] },
  // the bus (it rides like the cars: the front picture to the lower right, the back one to the upper left), the shelter and the sign
  prop_bus_front: { h: 104, anchor: [0.5, CAR_AY] },
  prop_bus_back: { h: 100, anchor: [0.5, CAR_AY] },
  prop_bus_shelter: { h: 84, anchor: [0.5, 0.9] },
  prop_bus_sign: { h: 66, anchor: [0.5, 0.97] },
  // the anchor is the centre of the footprint, not the front corner: the front corner is about 40 px lower
  // the stand people: the same size for every pose of one person (their pictures differ in height)
  char_player_boy_front: { h: 42.9, anchor: [0.5, 0.975] },
  char_player_boy_juicing: { h: 42.9, anchor: [0.5, 0.975] },
  char_player_boy_splashed: { h: 43.0, anchor: [0.5, 0.975] },
  char_player_girl_front: { h: 47.4, anchor: [0.5, 0.975] },
  char_player_girl_juicing: { h: 46.7, anchor: [0.5, 0.975] },
  char_helper_boy_front: { h: 42.8, anchor: [0.5, 0.975] },
  char_helper_boy_serving: { h: 43.5, anchor: [0.5, 0.975] },
  char_helper_girl_front: { h: 45.2, anchor: [0.5, 0.975] },
  char_fox_front: { h: 54, anchor: [0.5, 0.975] },
  char_fox_back: { h: 54, anchor: [0.5, 0.975] },
  char_fox_dizzy: { h: 64, anchor: [0.5, 0.975] },
  bld_house_yard: { h: 180, anchor: [0.5, 0.69] },
  bld_school: { h: 288, anchor: [0.5, 0.66] },
  bld_fountain: { h: 56, anchor: [0.5, 0.71] },
  bld_lifeguard: { h: 135, anchor: [0.5, 0.84] },
  // the town hall (sheet 27): the anchor is the middle of its foot (3.3 x 1.5 tiles, see the place townhall)
  bld_townhall: { h: 180.8, anchor: [0.493, 0.784] },
  // stand layers: every picture sits at its own spot around the table (dx, dy from the stand centre)
  // behind the table
  stand_cooler: { h: 26, anchor: [0.5, 0.9], dx: -24, dy: -18 },
  stand_bike: { h: 44, anchor: [0.5, 0.9], dx: 82, dy: 25 },
  stand_scooter: { h: 38, anchor: [0.5, 0.9], dx: 80, dy: 23 },
  stand_toolkit: { h: 17, anchor: [0.5, 0.85], dx: -1, dy: -27 },
  stand_chair: { h: 34, anchor: [0.5, 0.83], dx: 58, dy: -5 },
  stand_umbrella: { h: 136, anchor: [0.5, 0.96], dx: 27, dy: 9 },
  // the table and the second (blue) table of the big stand
  stand_table_blue: { h: 66, anchor: [0.5, 0.66], dx: -45, dy: -22 },
  // on the table, back to front
  item_lemon_pile: { h: 16, anchor: [0.5, 0.8], dx: -24, dy: -30 },
  item_pitcher_empty: { h: 30, anchor: [0.5, 0.9], dx: -6, dy: -25 },
  item_pitcher_full: { h: 30, anchor: [0.5, 0.9], dx: -6, dy: -25 },
  stand_dispenser: { h: 34, anchor: [0.5, 0.9], dx: -6, dy: -26 },
  stand_juicer_hand: { h: 15, anchor: [0.5, 0.85], dx: 17, dy: -20 },
  stand_cashbox: { h: 13, anchor: [0.5, 0.85], dx: 29, dy: -17 },
  item_coin_jar: { h: 15, anchor: [0.5, 0.9], dx: 29, dy: -17 },
  item_cups_pack: { h: 18, anchor: [0.5, 0.9], dx: 2, dy: -16 },
  item_cups_branded: { h: 18, anchor: [0.5, 0.9], dx: 2, dy: -16 },
  stand_flyers: { h: 8, anchor: [0.5, 0.8], dx: 7, dy: -9 },
  // in front of the stand
  stand_mascot: { h: 44, anchor: [0.5, 0.95], dx: -90, dy: -5 },
  // the anchor is the middle of the four legs; the legs stand 2.3 tiles apart around the table and the seller
  stand_tent: { h: 205, anchor: [0.493, 0.759], dx: 14, dy: -2 },
  stand_speaker: { h: 31, anchor: [0.5, 0.92], dx: 50, dy: 9 },
  stand_tv: { h: 54, anchor: [0.5, 0.93], dx: 66, dy: 42 },
  stand_sign: { h: 42, anchor: [0.5, 0.92], dx: -68, dy: 12 },
  item_cookies: { h: 13, anchor: [0.5, 0.85], dx: 21, dy: -10 },
  stand_juicer_lever: { h: 30, anchor: [0.5, 0.9], dx: 17, dy: -19 },
  // measured on the picture: the long side is 1.6 tiles, the top 22 px above the floor
  stand_table: { h: 76, anchor: [0.5, 0.66] },
  // the counter of the store (sheet 26, made one door longer with tools/extend_iso.py): 2.8 x 0.55 tiles, the top
  // STORE_TOP above the floor; the anchor is the middle of its foot, its front in line with the front of the table
  stand_store_counter: { h: 79.9, anchor: [0.501, 0.651], dx: -25.1, dy: -7.0 },
  // the card terminal on the counter (sheet 26b), on the right of the cups
  stand_store_terminal: { h: 15, anchor: [0.5, 0.84], dx: 10.6, dy: -9.7 },
  // indoor places: the wall image covers both back walls; its anchor is the back corner on the floor
  wall_mall: { h: 311, anchor: [0.5, 0.383] },
  wall_station: { h: 311, anchor: [0.5, 0.383] },
  bld_stage: { h: 160, anchor: [0.5, 0.69] },
  prop_vending: { h: 70, anchor: [0.5, 0.85] },
  prop_column: { h: 88, anchor: [0.5, 0.95], shadow: { dy: -9, share: 0.5 } },
  prop_luggage: { h: 44, anchor: [0.5, 0.8] },
  prop_sign_platform: { h: 64, anchor: [0.5, 0.95] },
  prop_bin: { h: 24, anchor: [0.5, 0.9] },
  prop_plant: { h: 54, anchor: [0.5, 0.92] },
  prop_balloons: { h: 80, anchor: [0.5, 0.97] },
  prop_kiosk_info: { h: 80, anchor: [0.5, 0.8] },
  // the store (sheet 28): the tables and the chairs stand on the middle of their foot; the seat of a chair is SEAT_H
  // (src/data/storeRoom.ts) above the floor
  prop_cafe_table: { h: 44.7, anchor: [0.5, 0.885] },
  prop_cafe_table_b: { h: 38.7, anchor: [0.5, 0.87] },
  prop_cafe_chair_l: { h: 50 * CAFE_CHAIR, anchor: [0.52, 0.815] },
  // (seen from behind: its backrest is on our side)
  prop_cafe_chair_r: { h: 44 * CAFE_CHAIR, anchor: [0.46, 0.77] },
  // (its backrest alone, drawn over somebody sitting on it: tools/make_chair_back.py)
  prop_cafe_chair_r_back: { h: 44 * CAFE_CHAIR, anchor: [0.46, 0.77] },
  // somebody sitting on that chair, the chair and the person in one picture (sheet 29b): sized and anchored so that
  // its chair stands exactly where prop_cafe_chair_r stands (tools/cut_sit_chair.py prints these, for the chair at
  // its full size)
  char_kid_a_sit_chair_back: { h: 77.2 * CAFE_CHAIR, anchor: [0.551, 0.844] },
  char_kid_b_sit_chair_back: { h: 72.4 * CAFE_CHAIR, anchor: [0.532, 0.876] },
  char_kid_c_sit_chair_back: { h: 76.5 * CAFE_CHAIR, anchor: [0.547, 0.847] },
  char_adult_a_sit_chair_back: { h: 79.4 * CAFE_CHAIR, anchor: [0.559, 0.848] },
  char_adult_b_sit_chair_back: { h: 79.1 * CAFE_CHAIR, anchor: [0.533, 0.857] },
  char_adult_c_sit_chair_back: { h: 81.7 * CAFE_CHAIR, anchor: [0.502, 0.839] },
  char_granny_a_sit_chair_back: { h: 81.2 * CAFE_CHAIR, anchor: [0.58, 0.837] },
  char_granny_b_sit_chair_back: { h: 84.1 * CAFE_CHAIR, anchor: [0.465, 0.834] },
  char_sport_a_sit_chair_back: { h: 83.7 * CAFE_CHAIR, anchor: [0.546, 0.833] },
  char_sport_b_sit_chair_back: { h: 81.4 * CAFE_CHAIR, anchor: [0.558, 0.821] },
  char_tourist_a_sit_chair_back: { h: 84.1 * CAFE_CHAIR, anchor: [0.55, 0.829] },
  char_tourist_b_sit_chair_back: { h: 81.6 * CAFE_CHAIR, anchor: [0.542, 0.838] },
  // the customers sitting with a cup (sheet 29): the anchor is on the hips, drawn on the seat
  ...Object.fromEntries(
    ['kid_a', 'kid_b', 'kid_c', 'adult_a', 'adult_b', 'adult_c', 'granny_a', 'granny_b', 'sport_a', 'sport_b', 'tourist_a', 'tourist_b'].flatMap((n) => [
      [`char_${n}_sit_front`, { h: 55, anchor: [0.45, 0.72] as [number, number] }],
      [`char_${n}_sit_back`, { h: 52, anchor: [0.55, 0.74] as [number, number] }],
    ]),
  ),
};
