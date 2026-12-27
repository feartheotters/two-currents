/* ================================================================== */
/*  Both bodies play one set of clips. The clips belong to the first   */
/*  body. The second one's joints rest at slightly different angles,   */
/*  which comes down to one fixed turn per bone. scripts/packBodies    */
/*  solves for those turns and stores them in the second body's file.  */
/* ================================================================== */

import * as THREE from 'three';

export interface ClipFit {
  /** Fixed turn of each bone, as x, y, z, w. */
  turns: Record<string, [number, number, number, number]>;
  /** How much further, or less far, the hips travel. */
  travel: number;
}

const STILL = new THREE.Quaternion();

/** Rewrites clips made for one skeleton so they play on another: undo(parent's turn) x rotation x bone's turn. */
export function fitClips(clips: Map<string, THREE.AnimationClip>, { turns, travel }: ClipFit, skeleton: THREE.Object3D): Map<string, THREE.AnimationClip> {
  const turnOf = (bone: string | undefined): THREE.Quaternion => {
    const turn = bone ? turns[bone] : undefined;
    return turn ? new THREE.Quaternion(...turn) : STILL;
  };
  const q = new THREE.Quaternion();
  const fitted = new Map<string, THREE.AnimationClip>();
  for (const [name, clip] of clips) {
    const tracks = clip.tracks.map((track) => {
      const copy = track.clone();
      const [bone, property] = track.name.split('.');
      if (property === 'position') copy.values = track.values.map((value) => value * travel);
      if (property === 'quaternion') {
        const before = turnOf(skeleton.getObjectByName(bone)?.parent?.name).clone().invert();
        const after = turnOf(bone);
        for (let i = 0; i < copy.values.length; i += 4) q.fromArray(track.values, i).premultiply(before).multiply(after).toArray(copy.values, i);
      }
      return copy;
    });
    fitted.set(name, new THREE.AnimationClip(name, clip.duration, tracks));
  }
  return fitted;
}
