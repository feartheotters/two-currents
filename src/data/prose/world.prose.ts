/* Short messages from the world: toasts, the flood marker, journal lines. */

import type { ProseEntry } from './types';

function note(id: string, mood: ProseEntry['mood'], text: string): ProseEntry {
  return { id, act: 0, beat: 'world', mood, text };
}

const entries: ProseEntry[] = [
  note('toast_no_way', 'tense', 'No way there on foot right now.'),
  note('toast_clue_left', 'hopeful', 'You leave a sign for {partner}.'),
  note('toast_sign_answered', 'tender', 'Somewhere on the trail, {partner} has found one of your signs.'),
  note('journal_sign_answered', 'tender', '{partner} found a sign you left. The trail between you feels shorter.'),
  note('toast_resting', 'calm', 'You lie down and rest. Time runs on. Move to get up.'),
  note('toast_sitting', 'calm', 'You sit. Time runs on. Move to get up.'),
  note('toast_bed_taken', 'calm', 'Someone is lying there already.'),
  note('toast_sit_wet', 'calm', 'There is nowhere dry to sit here.'),
  note('toast_nothing_to_eat', 'calm', 'Nothing in your pack to eat.'),
  note('toast_ate', 'calm', 'You eat the {item}. Strength comes back.'),
  note('toast_picked_clean', 'calm', 'Picked clean. Give it a few hours.'),
  note('toast_pack_full', 'calm', 'Your pack is full. Drop something from it to make room.'),
  note('toast_dropped', 'calm', 'You put it down: {item}. It will be here when you want it.'),
  note('toast_dropped_many', 'calm', 'You put down {count}: {item}. They will be here when you want them.'),
  note('toast_drop_where', 'calm', 'Not here. Stand on dry ground to put things down.'),
  note('toast_foraged', 'calm', 'Gathered: {item}.'),
  note('toast_trespass', 'tense', 'This is the other town\'s orchard, and no one here vouches for you. They will count it against you.'),
  note('toast_took_canoe', 'tense', 'You take a port canoe with no friend\'s word. The port will count it against you.'),
  note('toast_trust_up', 'hopeful', 'A gift across the quarrel. Word of it will travel.'),
  note('toast_boarded', 'calm', 'You push off.'),
  note('toast_landed', 'calm', 'You step ashore.'),
  note('toast_no_shore', 'tense', 'No shore within reach here.'),
  note('toast_too_far_to_swim', 'tense', 'Too far to swim on the strength you have. Rest first, or find a canoe.'),
  note('toast_swept_back', 'ominous', 'Out of strength, the current carries you back to where you last stood dry.'),
  note('toast_graphics_low', 'calm', 'Graphics are now on Low, to keep things smooth. You can change this in the menu.'),
  note('toast_partner_waves', 'tender', '{who} raises a hand to you.'),
  note('toast_partner_given', 'tender', 'You give {partner}: {item}.'),
  note('toast_partner_gave', 'tender', '{who} gives you: {item}.'),
  note('toast_partner_full', 'calm', '{partner} has no room to carry it.'),
  note('toast_coop_joined', 'hopeful', '{partner} is here, somewhere across the water.'),
  note('toast_coop_dropped', 'tense', '{partner} has lost the connection. They stand and wait for their player.'),
  note('toast_coop_alone', 'wistful', '{partner} goes on alone for now.'),
  note('toast_coop_back', 'hopeful', '{partner} is back.'),
  note('toast_coop_took_over', 'calm', 'The world goes on here now. {partner} can come back with the same room code.'),
  note('toast_saved', 'calm', 'Game saved.'),
  note('toast_loaded', 'calm', 'Game loaded.'),
  note('toast_no_save', 'calm', 'No saved game found.'),
  note('flood_marks_dry', 'calm', 'The water is below the first red band. The causeway is dry.'),
  note('flood_marks_wading', 'tense', 'The water is past the causeway stones. It can still be waded, slowly.'),
  note('flood_marks_cut', 'ominous', 'The water is over the third band. The causeway is cut. Canoe or ridge now.'),
  note('hint_climb', 'calm', 'Forward climbs, back comes down, left and right go round. Jump to leap clear. A long drop hurts, unless there is deep water under you.'),
  note('hint_rock', 'calm', 'Forward climbs the rock you look at. Look away from it, and forward takes you down. Jump leaps clear. Walk over an edge and you turn and hold on, but run and you go over. It tires you as swimming does.'),
  note('hint_swing', 'calm', 'Hold forward and you swing wider. Press Jump and you leap for the next vine as soon as you can reach it. Press it again, or with nothing ahead, and you let go. Slide down with Act.'),
  note('toast_swing_tiring', 'tense', 'Your hands are tiring. Find a tree, or slide down.'),
  note('toast_climb_tiring', 'tense', 'Your arms are tiring. Find a place to stand, or start down.'),
  note('toast_winded', 'tense', 'You are out of breath and cannot run. Walk or stand a while, or eat something.'),
  note('toast_climb_spent', 'tense', 'You have no strength left to climb. You let yourself down. Get your breath back first: rest or food is quickest.'),
  note('toast_up_a_tree', 'calm', 'Not from up here. Climb down first.'),
  note('toast_fall_hurt', 'tense', 'You land badly.'),
  note('toast_fall_hard', 'tense', 'You hit the ground hard. That was too far to drop.'),
  note('toast_fall_out', 'ominous', 'You hit the ground and everything goes dark for a while.'),
  note('hint_move', 'calm', 'Move with WASD or the left stick. Drag to look. Double-tap or double-click a place to go there. Tap or click a person or object to act.'),
];

export default entries;
