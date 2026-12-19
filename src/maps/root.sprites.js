import { Engine } from '../js/modules/core/engineContext.js';

/**
 * Root sprite definitions.
 * @type {import('../js/modules/game/propManager.js').SpriteConfig}
 */
export default {
	shared: {
		doorFront: {
			get resolution() {
				return Engine.LJS.vec2(16, 35);
			},
			get offset() {
				return Engine.LJS.vec2(0, 36);
			},
			cols: 5,
			animDelayOpen: 24,
			animSpeedOpen: 12,
			yOffset: -0.25,
			shadowBaselineOffset: 0.3,
			framesOpening: [1, 2, 3],
			framesOpen: [3],
			highlightConfig: {
				get resolution() {
					return Engine.LJS.vec2(20, 35);
				},
				get offset() {
					return Engine.LJS.vec2(72, 36);
				},
				get renderOffset() {
					return Engine.LJS.vec2(0, 0.1);
				},
			},
		},
		doorBehind: {
			get resolution() {
				return Engine.LJS.vec2(21, 35);
			},
			get offset() {
				return Engine.LJS.vec2(94, 36);
			},
			cols: 4,
			animDelayOpen: 20,
			animSpeedOpen: 10,
			yOffset: -0.4,
			shadowBaselineOffset: 0.3,
			framesOpening: [1, 2, 3],
			framesOpen: [3],
			highlightConfig: {
				get resolution() {
					return Engine.LJS.vec2(20, 35);
				},
				get offset() {
					return Engine.LJS.vec2(186, 36);
				},
				get renderOffset() {
					return { x: -0.2, y: -0.2 };
				},
			},
		},
		sign: {
			get resolution() {
				return Engine.LJS.vec2(20, 19);
			},
			get offset() {
				return Engine.LJS.vec2(230, 52);
			},
			shadowType: 'floor',
			highlightConfig: {
				get resolution() {
					return Engine.LJS.vec2(22, 11);
				},
				get offset() {
					return Engine.LJS.vec2(252, 52);
				},
				get renderOffset() {
					return Engine.LJS.vec2(0, 0.5);
				},
			},
		},
	},
	local: {
		boxes: {
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(19, 12);
			},
			get offset() {
				return Engine.LJS.vec2(208, 36);
			},
		},
		boxWarning: {
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(19, 10);
			},
			get offset() {
				return Engine.LJS.vec2(209, 50);
			},
		},
		signWarning: {
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(20, 14);
			},
			get offset() {
				return Engine.LJS.vec2(230, 36);
			},
		},
		dirtPiles: {
			shadowBaselineOffset: 0.1,
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(19, 7);
			},
			get offset() {
				return Engine.LJS.vec2(209, 63);
			},
		},
		promptFrame: {
			shadowType: 'wall',
			isAnimated: false,
			anchor: { x: 0.5, y: 0.5 },
			get resolution() {
				return Engine.LJS.vec2(30, 14);
			},
			get offset() {
				return Engine.LJS.vec2(252, 36);
			},
		},
		promptHorizontalLeft: {
			entityType: 'inputPrompt',
			logicalKey: 'A',
			anchor: { x: 0.5, y: 0.5 },
			get resolution() {
				return Engine.LJS.vec2(9, 9);
			},
			get offset() {
				return Engine.LJS.vec2(284, 36);
			},
			cols: 4,
			animations: {
				mnk: {
					keys: {
						A: 2,
						Q: 3,
						default: 0,
					},
					speed: 0,
					loop: false,
				},
				gamepad_default: { frames: [0], speed: 0, loop: false },
				gamepad_ps: { frames: [0], speed: 0, loop: false },
				gamepad_switch: { frames: [0], speed: 0, loop: false },
				touch: { frames: [1], speed: 0, loop: false },
			},
		},
		promptHorizontalRight: {
			entityType: 'inputPrompt',
			logicalKey: 'D',
			anchor: { x: 0.5, y: 0.5 },
			get resolution() {
				return Engine.LJS.vec2(9, 9);
			},
			get offset() {
				return Engine.LJS.vec2(328, 36);
			},
			cols: 5,
			animations: {
				mnk: {
					keys: {
						D: 2,
						E: 3,
						S: 4,
						default: 0,
					},
					speed: 0,
					loop: false,
				},
				gamepad_default: { frames: [0], speed: 0, loop: false },
				gamepad_ps: { frames: [0], speed: 0, loop: false },
				gamepad_switch: { frames: [0], speed: 0, loop: false },
				touch: { frames: [1], speed: 0, loop: false },
			},
		},
		gameCenter: {
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(127, 178);
			},
			get offset() {
				return Engine.LJS.vec2(0, 73);
			},
		},
		architecture: {
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(121, 110);
			},
			get offset() {
				return Engine.LJS.vec2(129, 181);
			},
		},
		websites: {
			isAnimated: false,
			get resolution() {
				return Engine.LJS.vec2(128, 72);
			},
			get offset() {
				return Engine.LJS.vec2(333, 57);
			},
		},
		// Doors
		slidingDouble: {
			get resolution() {
				return Engine.LJS.vec2(49, 55);
			},
			radius: 2.8,
			get offset() {
				return Engine.LJS.vec2(129, 73);
			},
			cols: 4,
			animDelayOpen: 24,
			animSpeedOpen: 12,
			yOffset: -0.56,
			shadowType: 'none',
			framesOpening: [1, 2, 3],
			framesOpen: [3],
			highlightConfig: {
				// Currently set for the Game arcade sign design, may need to create a generic version if reused and overwritten in the map's .config.js
				get resolution() {
					return Engine.LJS.vec2(50, 19);
				},
				get offset() {
					return Engine.LJS.vec2(276, 52);
				},
				get renderOffset() {
					return Engine.LJS.vec2(0.05, 3.56);
				},
			},
		},
		templeDoor: {
			isAnimated: false,
			framesClosed: [],
			get resolution() {
				return Engine.LJS.vec2(1, 1);
			},
			shadowType: 'none',
			highlightConfig: {
				get resolution() {
					return Engine.LJS.vec2(53, 65);
				},
				get offset() {
					return Engine.LJS.vec2(252, 181);
				},
				get renderOffset() {
					return Engine.LJS.vec2(0, 4.4);
				},
			},
		},
		webpageDoor: {
			get resolution() {
				return Engine.LJS.vec2(21, 27);
			},
			get offset() {
				return Engine.LJS.vec2(327, 221);
			},
			cols: 5,
			animDelayOpen: 18,
			animSpeedOpen: 10,
			yOffset: 1.5,
			shadowType: 'none',
			framesClosed: [],
			framesOpening: [0, 1, 2, 3, 4],
			framesOpen: [4],
			highlightConfig: {
				drawBehind: true,
				persistOnOpen: true,
				get resolution() {
					return Engine.LJS.vec2(40, 41);
				},
				get offset() {
					return Engine.LJS.vec2(390, 130);
				},
				get renderOffset() {
					return Engine.LJS.vec2(-0.5, 0.5);
				},
			},
		},
	},
};
