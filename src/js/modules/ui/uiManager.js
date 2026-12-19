import { Content } from '../content/content.js';
import { Events } from '../core/events.js';
import { LayeredInput } from '../core/layeredInputs.js';
import { Router } from '../core/router.js';
import { scrollToHash } from '../core/sharedUtils.js';
import { InputPrompts } from '../input/inputPrompts.js';
import { Navigation, NavigationController } from '../input/navigation.js';
import { VirtualCursor } from '../input/virtualCursor.js';
import { Obfuscator } from '../markdown/obfuscator.js';
import { Lang } from './lang.js';

/**
 * Orchestrates all DOM manipulations, UI state transitions, and event handling.
 */
export class UIManager {
	/**
	 * @param {AppController} app - Main application instance.
	 */
	constructor(app) {
		this.app = app;

		/** @type {Object} References to core DOM elements used across the application. */
		this.elements = {
			// Layer containers
			gameLayer: document.getElementById('game-layer'),
			textLayer: document.getElementById('text-layer'),

			// Dialog system
			dialogOverlay: document.getElementById('dialog-overlay'),
			dialogText: document.getElementById('dialog-text'),
			dialogChoices: document.getElementById('dialog-choices'),
			dialogPrompt: document.getElementById('dialog-prompt'),

			// Menus/modals
			gameMenu: document.getElementById('game-menu'),
			gameModal: document.getElementById('game-modal'),

			// Menu elements
			gameMenuButton: document.getElementById('menu-button'),
			gameMenuItems: document.querySelectorAll('#game-menu [role^="menuitem"]'),
			gameResetButton: document.getElementById('reset-button'),

			// Content containers
			gameModalContent: document.getElementById('game-modal-content'),
			textContent: document.getElementById('text-content'),
			tableOfContents: document.getElementById('text-table-of-contents'),

			// Text mode navigation
			textNav: document.getElementById('text-nav'),
			textNavbar: document.getElementById('text-navbar'),
			textHeader: document.querySelector('#text-layer h1'),

			// Overlays
			loadingOverlay: document.getElementById('loading-overlay'),
			interactionOverlay: document.getElementById('interaction-label-overlay'),
			interactionLabelText: document.getElementById('interaction-label-text'),

			// Touch interface
			touchControls: document.getElementById('touch-controls'),
			touchInstructions: document.getElementById('touch-instructions'),
			touchDontShow: document.getElementById('touch-dont-show'),
			virtualCursorTemplate: document.getElementById('template-virtual-cursor'),
			tmpl404Breadcrumbs: document.getElementById('template-404-breadcrumbs'),
			tmpl404Content: document.getElementById('template-404-content'),
		};

		/** @type {number} Timestamp when the last loading task started. */
		this.loadingStartTime = 0;
		/** @type {number} Timestamp of the last horizontal navigation move in menus. */
		this.lastSubmenuMoveTime = 0;
		/** @type {number|null} Handle for the interaction label's visibility timeout. */
		this.interactionOverlayTimeout = null;
	}

	/**
	 * @returns {number} the minimum time threshold for fade animations.
	 * @constant
	 */
	static get FADE_MIN_ELAPSED_MS() {
		return 16;
	}

	/**
	 * @returns {number} the duration in milliseconds for the interaction label to fade out before clearing text.
	 * @constant
	 */
	static get INTERACTION_FADE_CLEAR_MS() {
		return 500;
	}

	/**
	 * @returns {number} the standard duration for screen transitions and UI fades.
	 * @constant
	 */
	static get FADE_DURATION_MS() {
		return 500;
	}

	/**
	 * @returns {number} the minimum complexity score for the table of contents to be displayed.
	 * @constant
	 */
	static get TABLE_OF_CONTENTS_COMPLEXITY_THRESHOLD() {
		return 2.7;
	}

	/**
	 * @returns {number} the maximum nesting depth for the Table of Contents tree.
	 * @constant
	 */
	static get TABLE_OF_CONTENTS_MAX_DEPTH() {
		return 3;
	}

	/**
	 * Returns the LittleJS canvas element.
	 * @returns {HTMLCanvasElement|null} the canvas if it exists within the game layer.
	 */
	get canvas() {
		return this.elements.gameLayer?.querySelector('canvas');
	}

	/**
	 * Binds global DOM events and initializes interactive UI components.
	 */
	init() {
		if (this.elements.dialogOverlay) {
			this.elements.dialogOverlay.inert = true;
		}
		if (this.elements.interactionOverlay) {
			this.elements.interactionOverlay.inert = true;
		}

		// Virtual Cursor
		VirtualCursor.init(this.elements.virtualCursorTemplate);

		// Dialog System
		Events.on('dialog:show', (payload) => {
			this.showDialog(payload);
		});
		Events.on('dialog:hide', () => {
			this.hideDialog();
		});
		this.elements.dialogChoices?.addEventListener('keydown', (e) => {
			this.#handleMenuNavigation(e, this.elements.dialogChoices, 'x');
		});

		// Fix dialog box pointer events breaking because game mode is active.
		['pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach((event) => {
			this.elements.dialogOverlay?.addEventListener(event, (e) => {
				if (e.target.closest('.dialog-container')) {
					e.stopPropagation();
				}
			});
		});

		// Text Nav (Breadcrumbs)
		this.elements.textNav?.addEventListener('keydown', (e) => {
			const targetMenu = e.target.closest('.breadcrumbs, .nav-list');
			if (!targetMenu) {
				return;
			}
			// Horizontal-only navigation for breadcrumbs
			if (targetMenu.classList.contains('breadcrumbs')) {
				this.#handleMenuNavigation(e, targetMenu, 'x');
			}
			// Vertical-only navigation for the category list
			else if (targetMenu.classList.contains('nav-list')) {
				this.#handleMenuNavigation(e, targetMenu, 'y');
			}
		});

		// Text Navbar (Main Menu)
		this.elements.textNavbar?.addEventListener('keydown', (e) => {
			// Special handling for opening submenus with Down arrow
			if (e.key === 'ArrowDown' && document.activeElement) {
				if (document.activeElement.getAttribute('aria-haspopup') === 'menu') {
					e.preventDefault();
					this.toggleSubmenu(document.activeElement, true);
					return;
				}
			}

			this.#handleMenuNavigation(e, this.elements.textNavbar, 'x');
		});

		this.#setupGameMenuEvents();
		this.#setupGameModalEvents();
		this.#setupSubmenuEvents();
		this.#setupInteractionLabelEvents();

		this.#setupBackdropClick(this.elements.gameMenu);
		this.#setupBackdropClick(this.elements.gameModal);

		if (this.elements.textNavbar) {
			this.#resetTabFocus(this.elements.textNavbar);

			this.elements.textNavbar.addEventListener('focusout', (e) => {
				if (!this.elements.textNavbar.contains(e.relatedTarget)) {
					this.#resetTabFocus(this.elements.textNavbar);
				}
			});
		}

		// Load Preferences
		const storedReadability = localStorage.getItem('readabilityMode');
		if (storedReadability === 'true') {
			this.toggleReadabilityMode(true);
		} else if (storedReadability === null) {
			const prefersContrast = window.matchMedia('(prefers-contrast: more)').matches;
			if (prefersContrast) {
				this.toggleReadabilityMode(true);
			}
		}

		// Ensure the `marked` class exists for markdown styling
		if (this.elements.gameModalContent) {
			this.elements.gameModalContent.classList.add('marked');
		}
		if (this.elements.textContent) {
			this.elements.textContent.classList.add('marked');
		}

		// Contact Obfuscation Restoration
		document.addEventListener('focus', Obfuscator.restoreProtectedLink, true);
		document.addEventListener('mouseover', Obfuscator.restoreProtectedLink);
		document.addEventListener('click', Obfuscator.restoreProtectedLink);
		// Reveal before the print spooler grabs the DOM
		window.addEventListener('beforeprint', Obfuscator.revealAllForPrint);

		Events.on('route:changed', (payload) => {
			if (payload.mode === 'text') {
				const navButtons = document.querySelectorAll('#text-navbar button[data-nav-path]');
				for (const navButton of navButtons) {
					const isCurrent = payload.path.startsWith(navButton.dataset.navPath);
					navButton.disabled = isCurrent;
					if (isCurrent) {
						navButton.setAttribute('aria-current', 'page');
					} else {
						navButton.removeAttribute('aria-current');
					}
				}
			}
		});
	}

	/**
	 * Configures listeners for the in-game dialog menu.
	 * @private
	 */
	#setupGameMenuEvents() {
		if (!this.elements.gameMenu) {
			return;
		}

		this.elements.gameMenu.addEventListener('cancel', (e) => {
			e.preventDefault();
		});

		this.elements.gameMenu.addEventListener('close', () => {
			LayeredInput.deactivate(LayeredInput.LAYER_GAME_MENU);
			this.app.onModalClose();
			this.elements.gameMenuButton?.setAttribute('aria-expanded', 'false');
			this.elements.gameMenuButton?.focus({ focusVisible: false });

			if (this.app.mode === 'game') {
				Navigation.setContext(null);
			}
		});

		this.elements.gameMenu.addEventListener('open', () => {
			requestAnimationFrame(() => {
				const items = Array.from(
					this.elements.gameMenu.querySelectorAll('[role^="menuitem"], a[href], button')
				);
				const firstItem = items.find((el) => !el.disabled && el.offsetParent !== null);

				if (firstItem) {
					firstItem.tabIndex = 0;
					firstItem.focus({ focusVisible: true });
				}
			});

			this.elements.gameMenuButton?.setAttribute('aria-expanded', 'true');
		});

		this.elements.gameMenu.addEventListener('keydown', (e) => {
			if (
				(e.key === 'ArrowRight' || e.code === 'KeyD')
				&& document.activeElement?.getAttribute('aria-haspopup') === 'menu'
			) {
				e.preventDefault();
				this.toggleSubmenu(document.activeElement, true);
				return;
			}
			this.#handleMenuNavigation(e, this.elements.gameMenu, 'y');
		});
	}

	/**
	 * Configures listeners for the content modal dialog.
	 * @private
	 */
	#setupGameModalEvents() {
		if (!this.elements.gameModal) {
			return;
		}

		this.elements.gameModal.addEventListener('cancel', (e) => {
			e.preventDefault();
		});

		this.elements.gameModal.addEventListener('close', () => {
			LayeredInput.deactivate(LayeredInput.LAYER_GAME_MODAL);
			// Ensure the URL reverts to the parent path when closing a content node dialogue
			if (Router.currentMode === 'game') {
				const node = Content.findNodeByPath(Router.currentPath);
				if (node && node.type === 'content') {
					const parentPath = Router.currentPath.split('/').slice(0, -1).join('/');
					this.app.navigate(parentPath);
				}
			}

			this.app.onModalClose();

			Navigation.setContext(null);
		});
	}

	/**
	 * Configures click-to-toggle and outside-click-to-close logic for all submenus.
	 * @private
	 */
	#setupSubmenuEvents() {
		document.body.addEventListener('click', (e) => {
			const trigger = e.target.closest('[aria-haspopup="menu"]');
			if (!trigger) {
				const openTextMenu = document.getElementById('text-options-submenu');
				if (openTextMenu && !openTextMenu.hidden) {
					const textTrigger = document.querySelector(
						'[aria-controls="text-options-submenu"]'
					);
					if (
						!openTextMenu.contains(e.target)
						&& (!textTrigger || !textTrigger.contains(e.target))
					) {
						this.toggleSubmenu(textTrigger, false);
					}
				}
				return;
			}
			this.toggleSubmenu(trigger);
		});
	}

	/**
	 * Configures listeners for displaying world interaction text popups.
	 * @private
	 */
	#setupInteractionLabelEvents() {
		this.interactionOverlayTimeout = null;

		Events.on('interaction:label', (text) => {
			if (!this.elements.interactionOverlay || !this.elements.interactionLabelText) {
				return;
			}

			if (!text) {
				this.elements.interactionOverlay.inert = true;
				this.elements.interactionOverlay.classList.remove('shown');

				if (
					!this.interactionOverlayTimeout
					&& this.elements.interactionLabelText.textContent !== ''
				) {
					this.interactionOverlayTimeout = setTimeout(() => {
						if (this.elements.interactionLabelText) {
							this.elements.interactionLabelText.textContent = '';
						}
						this.interactionOverlayTimeout = null;
					}, UIManager.INTERACTION_FADE_CLEAR_MS);
				}
				return;
			}

			if (this.interactionOverlayTimeout) {
				clearTimeout(this.interactionOverlayTimeout);
				this.interactionOverlayTimeout = null;
			}
			this.elements.interactionLabelText.textContent = text;
			this.elements.interactionOverlay.inert = false;
			this.elements.interactionOverlay.classList.add('shown');
		});
	}

	/**
	 * Allows clicking the backdrop to close the dialog.
	 * @param {HTMLDialogElement} dialog - The dialog to apply this to.
	 * @private
	 */
	#setupBackdropClick(dialog) {
		let pointerDownTarget = null;

		dialog.addEventListener('pointerdown', (e) => {
			pointerDownTarget = e.target;
		});

		dialog.addEventListener('click', (e) => {
			if (e.target === dialog && pointerDownTarget === dialog) {
				dialog.close();
			}
			pointerDownTarget = null;
		});
	}

	/**
	 * Forces all modals, menus, and overlays to close (used during mode shifts).
	 * @private
	 */
	#resetGameInterface() {
		if (this.elements.gameMenu?.open) {
			this.elements.gameMenu.close();
		}
		if (this.elements.gameModal?.open) {
			this.elements.gameModal.close();
		}
		if (this.elements.dialogOverlay) {
			this.elements.dialogOverlay.inert = true;
			this.elements.dialogOverlay.classList.remove('shown');
		}

		if (this.elements.interactionOverlay) {
			this.elements.interactionOverlay.inert = true;
			this.elements.interactionOverlay.classList.remove('shown');
			if (this.elements.interactionLabelText) {
				this.elements.interactionLabelText.textContent = '';
			}
		}

		if (this.interactionOverlayTimeout) {
			clearTimeout(this.interactionOverlayTimeout);
			this.interactionOverlayTimeout = null;
		}

		if (this.elements.touchControls) {
			this.elements.touchControls.hidden = true;
		}
		if (this.elements.touchInstructions) {
			this.elements.touchInstructions.hidden = true;
		}

		Navigation.setContext(null);
	}

	/**
	 * Logic for 'roving tabindex' arrow navigation within a container.
	 * @param {KeyboardEvent} e - The keyboard event object.
	 * @param {HTMLElement} container - The DOM container holding the menu items.
	 * @param {string} [axis='both'] - Which arrow keys to listen to (`x`, `y`, or `both`).
	 * @returns {boolean} whether navigation was handled.
	 * @private
	 */
	#handleMenuNavigation(e, container, axis = 'both') {
		const allItems = Array.from(
			container.querySelectorAll('[role^="menuitem"], a[href], button')
		);
		const items = allItems.filter((el) => {
			if (el.disabled || el.hasAttribute('disabled')) {
				return false;
			}

			// Exclude items inside hidden parents
			const hiddenParent = el.closest('[hidden]');
			if (hiddenParent && hiddenParent !== container) {
				return false;
			}
			return el.offsetParent !== null;
		});

		if (items.length === 0) {
			return false;
		}

		const current = document.activeElement;
		const currentIndex = items.indexOf(current);
		if (currentIndex === -1) {
			return false;
		}

		let nextIndex = null;
		if (e.key === 'Home') {
			nextIndex = 0;
		} else if (e.key === 'End') {
			nextIndex = items.length - 1;
		} else if (e.code === 'KeyE') {
			e.preventDefault();
			current.click();
			return true;
		} else {
			const isDown =
				(axis === 'y' || axis === 'both') && (e.key === 'ArrowDown' || e.code === 'KeyS');
			const isUp =
				(axis === 'y' || axis === 'both')
				&& (e.key === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ');
			const isRight =
				(axis === 'x' || axis === 'both') && (e.key === 'ArrowRight' || e.code === 'KeyD');
			const isLeft =
				(axis === 'x' || axis === 'both')
				&& (e.key === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyQ');

			if (isDown || isRight) {
				nextIndex = (currentIndex + 1) % items.length;
			} else if (isUp || isLeft) {
				nextIndex = (currentIndex - 1 + items.length) % items.length;
			}
		}

		if (nextIndex !== null) {
			e.preventDefault();
			items[currentIndex].tabIndex = -1;
			items[nextIndex].tabIndex = 0;
			items[nextIndex].focus({ focusVisible: true });
			return true;
		}

		return false;
	}

	/**
	 * Resets the tab index of items in a container (First item 0, others -1).
	 * @param {HTMLElement} container - The DOM container holding the items to reset.
	 * @private
	 */
	#resetTabFocus(container) {
		const allItems = Array.from(
			container.querySelectorAll('[role^="menuitem"], a[href], button')
		);
		const items = allItems.filter((el) => {
			if (el.disabled || el.hasAttribute('disabled')) {
				return false;
			}
			const hiddenParent = el.closest('[hidden]');
			if (hiddenParent && hiddenParent !== container) {
				return false;
			}
			return el.offsetParent !== null;
		});
		items.forEach((el, i) => {
			el.tabIndex = i === 0 ? 0 : -1;
		});
	}

	/**
	 * Builds and displays the table of contents from the headings tree.
	 * @param {Array<Object>} headingsTree - The tree structure of headings.
	 * @private
	 */
	#displayTableOfContents(headingsTree) {
		const container = this.elements.tableOfContents;
		if (!container) {
			return;
		}

		container.innerHTML = '';
		container.hidden = false;

		const rootList = document.createElement('ol');
		headingsTree.forEach((heading, index) => {
			this.#appendHeadingToTableOfContents(rootList, heading, index, headingsTree.length, []);
		});
		container.appendChild(rootList);
	}

	/**
	 * Appends a heading to the table of contents.
	 * @param {HTMLElement} parentList - The parent list element.
	 * @param {Object} heading - The heading object.
	 * @param {number} index - The index of the heading.
	 * @param {number} total - The total number of headings.
	 * @param {Array<boolean>} parentsState - The state of the parent headings.
	 * @private
	 */
	#appendHeadingToTableOfContents(parentList, heading, index, total, parentsState) {
		const listItem = document.createElement('li');

		const isLast = index === total - 1;

		if (parentsState.length > 0) {
			// Create the marker span
			const marker = document.createElement('span');
			marker.setAttribute('aria-hidden', 'true');
			marker.classList.add('toc-marker');

			let prefix = '';
			// Vertical lines from parents: │ or space
			// We skip the first parent (top level) to keep things clean
			parentsState.slice(1).forEach((isParentLast) => {
				prefix += isParentLast ? '\u00A0\u00A0' : '│\u00A0';
			});

			// Current level connector: ├─ or └─
			prefix += isLast ? '└─' : '├─';

			marker.textContent = `${prefix}\u00A0`;
			listItem.appendChild(marker);
		}

		let item;
		if (heading.id != null) {
			item = document.createElement('a');
			item.setAttribute('href', `#${heading.id}`);
		} else {
			item = document.createElement('span');
		}
		item.textContent = heading.text;
		item.title = heading.text;
		listItem.appendChild(item);
		parentList.appendChild(listItem);

		if (heading.children && heading.children.length > 0) {
			const subList = document.createElement('ol');
			const newState = [...parentsState, isLast];
			heading.children.forEach((child, childIndex) => {
				this.#appendHeadingToTableOfContents(
					subList,
					child,
					childIndex,
					heading.children.length,
					newState
				);
			});
			listItem.appendChild(subList);
		}
	}

	/**
	 * Extracts headings from a container and builds a hierarchical tree.
	 * @param {HTMLElement} container - The container to extract headings from.
	 * @returns {Array<Object>} the hierarchical tree of headings.
	 * @private
	 */
	#getHeadingsTree(container) {
		const stack = [{ level: 0, children: [] }];
		let complexityScore = 0;

		const allHeadings = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6'));
		if (allHeadings.length === 0) {
			return { headings: [], complexity: 0 };
		}

		const h1s = allHeadings.filter((h) => {
			return h.tagName === 'H1';
		});
		const skipFirstH1 = h1s.length === 1 && allHeadings[0] === h1s[0];

		const headings = skipFirstH1 ? allHeadings.slice(1) : allHeadings;

		headings.forEach((heading) => {
			const level = parseInt(heading.tagName[1]);
			complexityScore += 1 / level;
			const node = {
				tag: heading.tagName.toLowerCase(),
				text: heading.textContent.trim(),
				id: heading.id || null,
				children: [],
			};

			while (stack[stack.length - 1].level >= level) {
				stack.pop();
			}

			if (stack.length > UIManager.TABLE_OF_CONTENTS_MAX_DEPTH) {
				return;
			}

			complexityScore += 1 / level;
			stack[stack.length - 1].children.push(node);
			stack.push({ level, ...node });
		});

		return { headings: stack[0].children, complexity: complexityScore };
	}

	/**
	 * Activates the full-screen loading layer.
	 * @param {boolean} [opaque=false] - If `true`, the background is fully solid white.
	 * @param {boolean} [fadeIn=false] - If `true`, performs a CSS transition.
	 */
	showLoading(opaque = false, fadeIn = false) {
		LayeredInput.activate(LayeredInput.LAYER_LOADING);

		const isHidden = this.elements.loadingOverlay.hidden;

		this.loadingStartTime = performance.now();
		this.elements.loadingOverlay.classList.toggle('opaque', opaque);

		if (fadeIn && isHidden) {
			this.elements.loadingOverlay.classList.add('fade-out');
			this.elements.loadingOverlay.hidden = false;
			// Trigger reflow
			void this.elements.loadingOverlay.offsetWidth;
			this.elements.loadingOverlay.classList.remove('fade-out');
		} else {
			this.elements.loadingOverlay.classList.remove('fade-out');
			this.elements.loadingOverlay.hidden = false;
		}

		document.body.setAttribute('aria-busy', 'true');
		this.app.setLock(true);
	}

	/**
	 * Dismisses the loading layer with an optional fade-out.
	 * @param {boolean} [fade=false] - If `true`, waits for the fade-out animation to finish.
	 * @returns {Promise<void>} (resolves) when the overlay is completely hidden.
	 */
	async hideLoading(fade = false) {
		LayeredInput.deactivate(LayeredInput.LAYER_LOADING);

		const elapsed = performance.now() - (this.loadingStartTime || 0);
		const shouldFade = fade && elapsed > UIManager.FADE_MIN_ELAPSED_MS;

		if (shouldFade) {
			this.elements.loadingOverlay.classList.add('fade-out');

			const prefersReducedMotion = window.matchMedia(
				'(prefers-reduced-motion: reduce)'
			).matches;
			const waitTime = prefersReducedMotion ? 0 : UIManager.FADE_DURATION_MS;

			await new Promise((resolve) => setTimeout(resolve, waitTime));
		}

		this.elements.loadingOverlay.hidden = true;
		this.elements.loadingOverlay.classList.remove('fade-out', 'opaque');
		document.body.setAttribute('aria-busy', 'false');

		// Only clear the interaction lock if the game is the active layer
		if (LayeredInput.isActive(LayeredInput.LAYER_GAME, true)) {
			this.app.setLock(false);
		}
	}

	/**
	 * Switches visibility between the game and text layers and manages focus.
	 * @param {string} mode - The target mode (`game` or `text`).
	 */
	setMode(mode) {
		if (mode === 'game') {
			this.elements.gameLayer.hidden = false;
			this.elements.textLayer.hidden = true;
			this.canvas?.focus({ focusVisible: false });
		} else {
			this.elements.gameLayer.hidden = true;
			this.elements.textLayer.hidden = false;
			this.elements.textLayer.setAttribute('tabindex', '-1');
			this.elements.textLayer.focus({ focusVisible: false });

			if (this.elements.textLayer) {
				this.elements.textLayer.scrollTop = 0;
			}

			this.#resetGameInterface();
			Navigation.setContext(this.elements.textLayer, { scroll: true, axis: null });

			if (this.elements.textNavbar) {
				this.#resetTabFocus(this.elements.textNavbar);
			}
		}
	}

	/**
	 * Applies or removes the readability-focused styling class.
	 * @param {boolean|null} [forceState=null] - Optional boolean to set state explicitly.
	 */
	toggleReadabilityMode(forceState = null) {
		const root = document.documentElement;
		const currentState = root.classList.contains('readability-mode');
		const newState = forceState !== null ? forceState : !currentState;

		if (newState) {
			root.classList.add('readability-mode');
		} else {
			root.classList.remove('readability-mode');
		}

		localStorage.setItem('readabilityMode', newState);

		const toggles = document.querySelectorAll('.js-readability-toggle');
		toggles.forEach((btn) => {
			btn.setAttribute('aria-checked', newState.toString());
		});
	}

	/**
	 * Consumes input for UI-specific layers (modals, menus, text).
	 * @param {Object} inputState - The current state from the Input module.
	 * @returns {boolean} `true` if the input was consumed by the UI.
	 */
	handleInput(inputState) {
		// UI Layer
		if (LayeredInput.isActive(LayeredInput.LAYER_GAME_MODAL)) {
			Navigation.update(inputState);
			if (inputState.back || inputState.menu) {
				this.closeGameModal();
			}
			return true;
		}

		// Text Layer
		if (LayeredInput.isActive(LayeredInput.LAYER_TEXT)) {
			if (inputState.menu) {
				this.focusTextNavbar();
				Navigation.lastMoveTime = performance.now();
				return true;
			}

			const submenuHandled = this.handleSubmenuInput(inputState);
			if (!submenuHandled) {
				Navigation.update(inputState);
			}

			// Browser History Navigation
			if (inputState.bumperLeft) {
				window.history.back();
			} else if (inputState.bumperRight) {
				window.history.forward();
			}

			return true;
		}

		// Modal layers
		if (LayeredInput.isActive(LayeredInput.LAYER_DIALOG)) {
			Navigation.update(inputState);
			return true;
		}
		if (LayeredInput.isActive(LayeredInput.LAYER_GAME_MENU)) {
			const submenuHandled = this.handleSubmenuInput(inputState);
			if (!submenuHandled) {
				Navigation.update(inputState);

				if (inputState.menu || inputState.back) {
					this.app.closeGameMenu();
				}
			}
			return true;
		}

		return false;
	}

	/**
	 * Focuses the top text navbar and scrolls text mode content to the top.
	 */
	focusTextNavbar() {
		if (this.elements.textLayer) {
			const prefersReducedMotion = window.matchMedia(
				'(prefers-reduced-motion: reduce)'
			).matches;
			this.elements.textLayer.scrollTo({
				top: 0,
				behavior: prefersReducedMotion ? 'auto' : 'smooth',
			});
		}

		if (this.elements.textNavbar) {
			const openTrigger = this.elements.textNavbar.querySelector(
				'[aria-haspopup="menu"][aria-expanded="true"]'
			);
			if (openTrigger) {
				this.toggleSubmenu(openTrigger, false);
			}

			const buttons = Array.from(
				this.elements.textNavbar.querySelectorAll(
					'button:not([disabled]), a[href]:not([disabled])'
				)
			).filter((el) => el.offsetParent !== null && !el.closest('[hidden]'));

			if (buttons.length > 0) {
				buttons.forEach((btn, i) => {
					btn.tabIndex = i === 0 ? 0 : -1;
				});
				buttons[0].focus({ focusVisible: true });
			}
		}
	}

	/**
	 * Displays the main in-game navigation dialog.
	 */
	openGameMenu() {
		this.app.setPause(true);
		this.elements.gameMenu.showModal();
		Navigation.setContext(this.elements.gameMenu, { scroll: false, axis: 'y', roving: true });
		this.elements.gameMenu.dispatchEvent(new Event('open'));
	}

	/**
	 * Closes the main in-game navigation dialog.
	 */
	closeGameMenu() {
		if (this.elements.gameMenu) {
			const expanded = this.elements.gameMenu.querySelectorAll('[aria-expanded="true"]');
			expanded.forEach((el) => this.toggleSubmenu(el, false));
		}

		this.elements.gameMenu.close();
		Navigation.setContext(null);
	}

	/**
	 * Shows the dialog overlay and populates its content.
	 * @param {Object} payload - The dialog payload.
	 * @param {string} payload.text - The text to display.
	 * @param {Array<Object>} [payload.choices] - Array of choice objects.
	 */
	showDialog(payload) {
		LayeredInput.activate(LayeredInput.LAYER_DIALOG);

		if (this.elements.dialogOverlay) {
			this.elements.dialogOverlay.inert = false;
			this.elements.dialogOverlay.classList.add('shown');
		}

		if (this.elements.dialogText) {
			this.elements.dialogText.innerHTML = '';

			if (payload.element instanceof HTMLElement) {
				this.elements.dialogText.appendChild(payload.element);
			} else {
				this.elements.dialogText.innerHTML = payload.textLangKey
					? Lang.getHtmlString(payload.textLangKey, null, payload.text)
					: payload.text;
			}
		}

		this.elements.dialogPrompt?.addEventListener('click', (e) => {
			e.preventDefault();
			if (this.app.Input) {
				this.app.Input.virtualState.interact = true;
			}
		});

		if (this.elements.dialogChoices) {
			this.elements.dialogChoices.innerHTML = '';

			if (payload.choices && payload.choices.length > 0) {
				if (this.elements.dialogPrompt) this.elements.dialogPrompt.hidden = true;

				payload.choices.forEach((choice, index) => {
					const btn = document.createElement('button');
					btn.textContent = choice.langKey
						? Lang.getString(choice.langKey, null, choice.label)
						: choice.label;

					btn.tabIndex = index === 0 ? 0 : -1;

					btn.addEventListener('click', () => {
						if (typeof choice.action === 'function') {
							choice.action();
						}
					});

					this.elements.dialogChoices.appendChild(btn);
				});

				Navigation.setContext(this.elements.dialogChoices, { axis: 'x', roving: true });

				const firstBtn = this.elements.dialogChoices.querySelector('button');
				if (firstBtn) {
					firstBtn.focus({ focusVisible: true });
				}
			} else {
				if (this.elements.dialogPrompt) {
					this.elements.dialogPrompt.hidden = false;
					this.elements.dialogPrompt.focus({ focusVisible: true });
				}
				Navigation.setContext(null);
			}
		}

		// Force the input prompt module to scan and format the dynamic [data-prompt] tag
		InputPrompts.refresh(this.elements.dialogOverlay);
	}

	/**
	 * Hides the dialog overlay.
	 */
	hideDialog() {
		LayeredInput.deactivate(LayeredInput.LAYER_DIALOG);

		if (this.elements.dialogOverlay) {
			this.elements.dialogOverlay.inert = true;
			this.elements.dialogOverlay.classList.remove('shown');
		}

		Navigation.setContext(null);
	}

	/**
	 * Manually closes the content modal dialog.
	 */
	closeGameModal() {
		this.elements.gameModal.close();
	}

	/**
	 * Toggles the expanded state of a nested menu.
	 * @param {HTMLElement} trigger - The button that opens/closes the menu.
	 * @param {boolean|null} [forceState=null] - Optional boolean to set state explicitly.
	 */
	toggleSubmenu(trigger, forceState = null) {
		const targetId = trigger.getAttribute('aria-controls');
		if (!targetId) {
			return;
		}

		const targetMenu = document.getElementById(targetId);
		if (!targetMenu) {
			return;
		}

		const currentlyExpanded = trigger.getAttribute('aria-expanded') === 'true';
		const shouldExpand = forceState !== null ? forceState : !currentlyExpanded;

		if (shouldExpand === currentlyExpanded) {
			return;
		}

		if (shouldExpand) {
			trigger.setAttribute('aria-expanded', 'true');
			targetMenu.hidden = false;

			Navigation.pushContext(targetMenu, {
				roving: true,
				axis: 'y',
				autoFocus: true,
			});

			const closeHandler = (e) => {
				if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
					e.stopPropagation();
				}

				if (e.key === 'Tab') {
					this.toggleSubmenu(trigger, false);
					return;
				}

				if (e.key === 'Home' || e.key === 'End') {
					e.preventDefault();
					e.stopPropagation();
					this.#handleMenuNavigation(e, targetMenu, 'y');
					return;
				}

				if (
					e.key === 'Escape'
					|| e.key === 'ArrowLeft'
					|| e.code === 'KeyA'
					|| e.code === 'KeyQ'
				) {
					e.preventDefault();
					this.toggleSubmenu(trigger, false);
					trigger.focus({ focusVisible: true });
				} else if (
					e.key === 'ArrowUp'
					|| e.key === 'ArrowDown'
					|| e.code === 'KeyW'
					|| e.code === 'KeyS'
					|| e.code === 'KeyZ'
					|| e.code === 'KeyE'
				) {
					e.preventDefault();
					this.#handleMenuNavigation(e, targetMenu, 'y');
				}
			};
			targetMenu.addEventListener('keydown', closeHandler);
			targetMenu._closeHandler = closeHandler;
		} else {
			trigger.setAttribute('aria-expanded', 'false');
			targetMenu.hidden = true;

			this.#resetTabFocus(targetMenu);

			Navigation.popContext();

			const parentMenu = trigger.closest(
				'#text-navbar, #game-menu, [role="menubar"], [role="menu"]'
			);
			if (parentMenu) {
				const buttons = parentMenu.querySelectorAll('button, a[href]');
				buttons.forEach((btn) => {
					btn.tabIndex = btn === trigger ? 0 : -1;
				});
			}
			trigger.focus({ focusVisible: true });

			if (targetMenu._closeHandler) {
				targetMenu.removeEventListener('keydown', targetMenu._closeHandler);
				delete targetMenu._closeHandler;
			}
		}
	}

	/**
	 * Injects content into the game modal and displays it.
	 * @param {string} html - The raw HTML string to insert into the modal.
	 * @param {boolean} [resetScroll=true] - Whether to reset the scroll position to the top.
	 * @param {string} [titleLangKey=null] - The translation key for the modal title.
	 * @param {string} [fallbackTitle=null] - The fallback title.
	 */
	displayContentInModal(html, resetScroll = true, titleLangKey = null, fallbackTitle = null) {
		LayeredInput.activate(LayeredInput.LAYER_GAME_MODAL);

		if (titleLangKey) {
			this.elements.gameModal.classList.add('langAttr');
			this.elements.gameModal.setAttribute('data-langattr', 'data-windowtitle');
			this.elements.gameModal.setAttribute('data-langdata_windowtitle', titleLangKey);
			this.elements.gameModal.setAttribute(
				'data-windowtitle',
				Lang.getString(titleLangKey, null, fallbackTitle)
			);
		} else if (fallbackTitle) {
			this.elements.gameModal.classList.remove('langAttr');
			this.elements.gameModal.removeAttribute('data-langattr');
			this.elements.gameModal.removeAttribute('data-langdata_windowtitle');
			this.elements.gameModal.setAttribute('data-windowtitle', fallbackTitle);
		} else {
			this.elements.gameModal.removeAttribute('data-windowtitle');
		}

		this.elements.gameModalContent.innerHTML = html;

		Lang.performTranslation(this.elements.gameModalContent);

		const scrollables = this.elements.gameModalContent.querySelectorAll(
			'pre code, .embed-container'
		);
		scrollables.forEach((el) => el.setAttribute('tabindex', '0'));

		Obfuscator.processDomElements(this.elements.gameModalContent);

		InputPrompts.refresh(this.elements.gameModalContent);

		if (!this.elements.gameModal.open) {
			this.app.setLock(true);
			Navigation.setContext(this.elements.gameModalContent, { scroll: true, axis: null });
			this.elements.gameModal.showModal();
		}

		this.elements.gameModalContent.focus({ preventScroll: true, focusVisible: false });

		requestAnimationFrame(() => {
			if (resetScroll) {
				const modalScrollContainer =
					this.elements.gameModal.querySelector('.modal-content');
				if (modalScrollContainer) {
					modalScrollContainer.scrollTop = 0;
				}
			}

			this.elements.gameModalContent.focus({ preventScroll: true, focusVisible: false });
			scrollToHash(window.location.hash, this.elements.gameModalContent, 'auto');
		});
	}

	/**
	 * Injects content into the text-mode view.
	 * @param {string} html - The raw HTML string to insert into the view.
	 */
	displayContentInTextView(html) {
		this.elements.textContent.innerHTML = html;

		Lang.performTranslation(this.elements.textContent);

		const scrollables = this.elements.textContent.querySelectorAll(
			'pre code, .embed-container'
		);
		scrollables.forEach((el) => el.setAttribute('tabindex', '0'));

		Obfuscator.processDomElements(this.elements.textContent);

		if (this.elements.textLayer) {
			this.elements.textLayer.scrollTop = 0;
		}

		this.elements.textContent.focus({ preventScroll: true, focusVisible: false });

		if (this.elements.tableOfContents) {
			this.elements.tableOfContents.innerHTML = '';
			this.elements.tableOfContents.hidden = true;
		}

		const headingsTree = this.#getHeadingsTree(this.elements.textContent);
		if (headingsTree.complexity > UIManager.TABLE_OF_CONTENTS_COMPLEXITY_THRESHOLD) {
			this.#displayTableOfContents(headingsTree.headings);
		}

		scrollToHash(window.location.hash, this.elements.textContent, 'auto');
	}

	/**
	 * Enables or disables the 'Return to Start' menu item.
	 * @param {boolean} disabled - Whether the button should be disabled.
	 */
	setResetButtonState(disabled) {
		if (this.elements.gameResetButton) {
			this.elements.gameResetButton.disabled = disabled;
		}
	}

	/**
	 * Displays a localized 404 error page inside the text view.
	 */
	render404() {
		if (this.elements.textLayer) {
			this.elements.textLayer.scrollTop = 0;
		}

		if (this.elements.textNav && this.elements.tmpl404Breadcrumbs) {
			this.elements.textNav.innerHTML = '';
			const clone = this.elements.tmpl404Breadcrumbs.content.cloneNode(true);
			const link = clone.querySelector('a');
			if (link) {
				link.href = `/${this.app.mode}`;
			}
			this.elements.textNav.appendChild(clone);
			Lang.performTranslation(this.elements.textNav);
		}

		if (this.elements.textContent && this.elements.tmpl404Content) {
			this.elements.textContent.innerHTML = '';
			const clone = this.elements.tmpl404Content.content.cloneNode(true);
			this.elements.textContent.appendChild(clone);
			Lang.performTranslation(this.elements.textContent);
		}

		if (this.elements.tableOfContents) {
			this.elements.tableOfContents.innerHTML = '';
			this.elements.tableOfContents.hidden = true;
		}
	}

	/**
	 * Processes gamepad and axis input for opening, closing, and navigating submenus.
	 * @param {Object} inputState - The current state of the Input module.
	 * @returns {boolean} `true` if submenu input was handled and consumed.
	 */
	handleSubmenuInput(inputState) {
		const now = performance.now();

		// Handle Gamepad B (Back) to close any currently expanded nested submenu
		if (inputState.back) {
			const activeContainer = document.querySelector('dialog[open], #text-navbar');
			const openSubmenuTrigger = activeContainer?.querySelector(
				'[aria-haspopup="menu"][aria-expanded="true"][aria-controls$="submenu"]'
			);
			if (openSubmenuTrigger) {
				this.lastSubmenuMoveTime = now;
				Navigation.lastMoveTime = now;
				this.toggleSubmenu(openSubmenuTrigger, false);
				openSubmenuTrigger.focus({ focusVisible: true });
				return true;
			}
		}

		if (now - this.lastSubmenuMoveTime < NavigationController.NAV_DEBOUNCE) {
			return false;
		}

		let axisX = inputState.navAxis.x;
		let axisY = inputState.navAxis.y;

		if (
			!VirtualCursor.isActive
			&& Math.abs(inputState.cursorAxis.x) > NavigationController.NAVIGATE_DEADZONE
		) {
			axisX = Math.sign(inputState.cursorAxis.x);
		}
		if (
			!VirtualCursor.isActive
			&& Math.abs(inputState.cursorAxis.y) > NavigationController.NAVIGATE_DEADZONE
		) {
			axisY = Math.sign(inputState.cursorAxis.y);
		}

		const current = document.activeElement;
		if (!current) {
			return false;
		}

		const isTextNavbar = current.closest('#text-navbar') !== null;
		const isGameMenu = current.closest('#game-menu') !== null;

		// Directional open: Down for text navbar, Right for game menu
		if (
			current.getAttribute('aria-haspopup') === 'menu'
			&& current.getAttribute('aria-expanded') !== 'true'
			&& current.getAttribute('aria-controls')?.endsWith('submenu')
		) {
			const shouldOpen =
				(isTextNavbar && axisY < -NavigationController.NAVIGATE_DEADZONE)
				|| (isGameMenu && axisX > NavigationController.NAVIGATE_DEADZONE);

			if (shouldOpen) {
				this.lastSubmenuMoveTime = now;
				Navigation.lastMoveTime = now;
				this.toggleSubmenu(current, true);
				return true;
			}
		}

		// Directional close: Left or Up when inside an open submenu
		const submenu = current.closest('[role="menu"]');
		if (submenu && submenu.id && submenu.id.endsWith('submenu')) {
			const trigger = document.querySelector(`[aria-controls="${submenu.id}"]`);
			if (trigger) {
				const shouldClose =
					axisX < -NavigationController.NAVIGATE_DEADZONE
					|| (isTextNavbar && axisY > NavigationController.NAVIGATE_DEADZONE);

				if (shouldClose) {
					this.lastSubmenuMoveTime = now;
					Navigation.lastMoveTime = now;
					this.toggleSubmenu(trigger, false);
					trigger.focus({ focusVisible: true });
					return true;
				}
			}
		}

		return false;
	}
}
