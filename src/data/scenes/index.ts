/* ================================================================== */
/*  Loads every file named *.scene.ts in this folder and registers     */
/*  its scenes. Adding a scene = adding a file. Nothing else changes.  */
/* ================================================================== */

import { registerScene, type SceneDefinition } from '../../sim/scenes';

const FILES = import.meta.glob<SceneDefinition[]>('./*.scene.ts', { eager: true, import: 'default' });

Object.values(FILES).forEach((scenes) => scenes.forEach(registerScene));
