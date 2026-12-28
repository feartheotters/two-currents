/* ================================================================== */
/*  Builds: slight or broad, lean or heavy. Everyone with the same     */
/*  body shares one mesh. What differs is how each bone stretches the  */
/*  skin round it, and that is folded into the skeleton's own          */
/*  matrices. So a build costs no memory and no time to draw, and      */
/*  hair and skinned clothes follow by themselves.                     */
/* ================================================================== */

import * as THREE from 'three';
import type { Features } from '../data/features';
import { boneMatrices, movedJoints, PLAIN_STRETCH, type Joint, type Stretch } from './bodyShape';

/** Height, head, hands and feet stay as they are, so every pose and every clip still fits. */
export function stretchOf({ frame, weight }: Pick<Features, 'frame' | 'weight'>): Stretch {
  const waist = 1 + 0.05 * frame + 0.2 * weight;
  return {
    ...PLAIN_STRETCH,
    shoulder: 1 + 0.1 * frame + 0.025 * weight,
    chest: 1 + 0.09 * frame + 0.11 * weight,
    waist,
    // Weight goes to the belly before the sides.
    belly: waist + 0.14 * Math.max(0, weight),
    hip: 1 + 0.03 * frame + 0.1 * weight,
    limb: 1 + 0.09 * frame + 0.13 * weight,
  };
}

interface BoneBuild {
  /** Where the joint is, and where this build has it. */
  from: THREE.Vector3;
  to: THREE.Vector3;
  inverse: THREE.Matrix4;
  /** The bone's stretch in its own space, for things that hang from it. Null if it does not stretch. */
  own: THREE.Matrix4 | null;
}

const still = (matrix: THREE.Matrix3): boolean => new THREE.Matrix3().elements.every((value, i) => Math.abs(value - matrix.elements[i]) < 1e-5);

export class Build {
  private readonly plain: THREE.Matrix4[];
  private readonly bones: BoneBuild[];

  /** `skeleton` stands in its bind pose at the origin, with the joints given. */
  constructor(private readonly skeleton: THREE.Skeleton, joints: readonly Joint[], stretch: Stretch) {
    this.plain = skeleton.boneInverses.map((inverse) => inverse.clone());
    const matrices = boneMatrices(joints, stretch);
    const moved = movedJoints(joints, matrices, stretch);
    this.bones = joints.map((joint, i) => {
      const across = new THREE.Matrix4().setFromMatrix3(matrices[i]);
      const parent = joint.parent >= 0 ? joint.parent : null;
      /** From the parent bone, in its own space. */
      const local = (all: readonly Joint[]) => (parent === null ? all[i].position.clone() : all[i].position.clone().sub(all[parent].position).applyQuaternion(joints[parent].rotation.clone().invert()));
      const turn = new THREE.Matrix4().makeRotationFromQuaternion(joint.rotation);
      return {
        from: local(joints),
        to: local(moved),
        // The skin round the bone is stretched about its joint first, and only then follows the bone.
        inverse: this.plain[i].clone().multiply(new THREE.Matrix4().makeTranslation(joint.position).multiply(across).multiply(new THREE.Matrix4().makeTranslation(joint.position.clone().negate()))),
        own: still(matrices[i]) ? null : turn.clone().invert().multiply(across).multiply(turn),
      };
    });
  }

  /** Back to the shared body, in its bind pose. Clothes are cut on that. */
  takeOff(): void {
    this.skeleton.boneInverses.forEach((inverse, i) => inverse.copy(this.plain[i]));
    this.skeleton.pose();
  }

  /** Gives the body its build. `hung` are the things that hang from its bones, just made. */
  putOn(hung: readonly THREE.Object3D[]): void {
    this.skeleton.boneInverses.forEach((inverse, i) => inverse.copy(this.bones[i].inverse));
    this.skeleton.bones.forEach((bone, i) => {
      // The bones above the first joint are the rig's own, and it never moves.
      if (this.bones[i].from.distanceToSquared(this.bones[i].to) > 1e-12) bone.position.add(this.bones[i].to).sub(this.bones[i].from);
    });
    for (const thing of hung) {
      const own = this.bones[this.skeleton.bones.indexOf(thing.parent as THREE.Bone)]?.own;
      if (!own) continue;
      thing.updateMatrix();
      thing.matrix.premultiply(own);
      thing.matrixAutoUpdate = false;
    }
  }
}
