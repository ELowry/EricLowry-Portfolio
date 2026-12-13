import { escapeHtml } from '../core/sharedUtils.js';
import { Lang } from '../ui/lang.js';

/**
 * Utilities for obfuscating text, providing a marked.js extension, and processing obfuscated DOM elements to deter automated scraping.
 */
export class Obfuscator {
	/**
	 * @returns {string} the name identifier for the marked.js extension.
	 * @constant
	 */
	static get EXTENSION_NAME() {
		return 'obfuscator';
	}

	/**
	 * @returns {string} the target CSS selector for encoded payload elements in the DOM.
	 * @constant
	 */
	static get TARGET_SELECTOR() {
		return '.obfuscated-content';
	}

	/**
	 * @returns {string} the token used to inject the current epoch into strings.
	 * @constant
	 */
	static get EPOCH_TOKEN() {
		return '__EPOCH__';
	}

	/**
	 * Reverses a string.
	 * @param {string} str - The string to reverse.
	 * @returns {string} the reversed string.
	 * @private
	 */
	static #reverse(str) {
		return str.split('').reverse().join('');
	}

	/**
	 * Applies ROT13 transformation to a string.
	 * @param {string} str - The string to apply ROT13 to.
	 * @returns {string} the ROT13 transformed string.
	 * @private
	 */
	static #rot13(str) {
		return str.replace(/[a-zA-Z]/g, (c) => {
			const base = c <= 'Z' ? 65 : 97;
			return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
		});
	}

	/**
	 * Applies an XOR cipher to a string using a given key.
	 * @param {string} str - The input string to encode or decode.
	 * @param {string} key - The cipher key.
	 * @returns {string} The XOR transformed string.
	 * @private
	 */
	static #xor(str, key) {
		return str
			.split('')
			.map((char, i) =>
				String.fromCharCode(char.charCodeAt(0) ^ key.charCodeAt(i % key.length))
			)
			.join('');
	}

	/**
	 * Generates a random alphanumeric key.
	 * @param {number} [length=4] - The length of the key to generate.
	 * @returns {string} The generated random key.
	 * @private
	 */
	static #generateKey(length = 4) {
		const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
		return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join(
			''
		);
	}

	/**
	 * Checks if a string is valid Base64.
	 * @param {string} string - The string to check.
	 * @returns {boolean} true if the string is valid Base64, false otherwise.
	 * @private
	 */
	static #isBase64(string) {
		try {
			if (/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(string)) {
				return true;
			}
		} catch {
			// Invalid base64 string
		}
		return false;
	}

	/**
	 * Converts characters randomly to hex or decimal HTML entities.  
	 * Ensures non-Latin1 characters are converted to safely pass through base64 encoding.
	 * @param {string} text - The text to convert to entities.
	 * @returns {string} the text converted to entities.
	 * @private
	 */
	static #encodeToEntities(text) {
		let output = '';

		for (let i = 0; i < text.length; i++) {
			const charCode = text.charCodeAt(i);
			const formatChance = Math.random();

			if (charCode > 255 || formatChance < 0.33) {
				output += `&#${charCode};`;
			} else if (formatChance < 0.66) {
				output += `&#x${charCode.toString(16)};`;
			} else {
				output += text[i];
			}
		}

		return output;
	}

	/**
	 * Replaces the epoch token in a string with a base36 compressed timestamp.
	 * @param {string} str - The string to process.
	 * @returns {string} the processed string.
	 * @private
	 */
	static #injectEpochToken(str) {
		if (str && typeof str === 'string' && str.includes(Obfuscator.EPOCH_TOKEN)) {
			const epochStr = Date.now().toString(36);
			return str.split(Obfuscator.EPOCH_TOKEN).join(epochStr);
		}
		return str;
	}

	/**
	 * @returns {Array<Object>} the array of custom extensions for marked.js.
	 * @private
	 */
	static #getMarkedExtensions() {
		return [
			{
				name: Obfuscator.EXTENSION_NAME,
				level: 'inline',
				/**
				 * Hints to the marked.js parser where the next token starts.
				 * Required for inline extensions to function correctly mid-string.
				 * @param {string} src - The source string to search.
				 * @returns {number|undefined} the index of the next token, or undefined if not found.
				 */
				start(src) {
					return src.match(/(?:&#8203;|\u200B)/)?.index;
				},
				/**
				 * Tokenizer for matching text bounded by zero-width spaces.
				 * @param {string} src - The source string to tokenize.
				 * @returns {Object|void} the tokenized content, or void if no match found.
				 */
				tokenizer(src) {
					const rule = /^(?:&#8203;|\u200B)(.*?)(?:&#8203;|\u200B)/;
					const match = rule.exec(src);

					if (match) {
						return {
							type: Obfuscator.EXTENSION_NAME,
							raw: match[0],
							text: match[1],
						};
					}
				},
				/**
				 * Renders the obfuscated token into a safe HTML structure for DOM injection.
				 * @param {Object} token - The token to render.
				 * @returns {string} the rendered HTML for the token.
				 */
				renderer(token) {
					const cleanText = token.text.trim();
					const rawDecoded = Obfuscator.resolveStorageCipher(cleanText);
					const payload = Obfuscator.#injectEpochToken(rawDecoded);
					const encodedPayload = Obfuscator.obfuscate(payload);

					return `<span class="${Obfuscator.TARGET_SELECTOR.replace('.', '')}" data-payload="${encodedPayload}" data-nosnippet></span>`;
				},
			},
		];
	}

	/**
	 * Builds a protected HTML anchor link for email or phone contacts.
	 * @param {string} href - The link href.
	 * @param {string} text - The raw link text.
	 * @param {string} [title=''] - Optional link title attribute.
	 * @returns {string} The rendered HTML string for the protected link.
	 * @private
	 */
	static #buildProtectedLink(href, text, title = '') {
		if (typeof navigator !== 'undefined') {
			const isCrawler = /bot|crawler|spider|crawling|slurp|yandex/i.test(
				navigator.userAgent || ''
			);
			if (navigator.webdriver || isCrawler) {
				return '<span class="protected-link" data-nosnippet></span>';
			}
		}

		const isMail = href.startsWith('mailto:');
		const value = isMail ? href.replace('mailto:', '') : href.replace('tel:', '');

		const processField = (input) => {
			const rawDecoded = Obfuscator.resolveStorageCipher(input);
			const tokenized = Obfuscator.#injectEpochToken(rawDecoded);
			return {
				decoded: tokenized,
				encoded: Obfuscator.obfuscate(tokenized),
			};
		};

		const valueData = processField(value);
		const textData = processField(text);

		const hasEmail = textData.decoded.includes('@');
		const hasPhone = /[\d\s+\-()]{7,}/.test(textData.decoded);

		let displayText = textData.encoded;
		let isObfuscated = false;

		if ((isMail && hasEmail) || (!isMail && hasPhone)) {
			displayText = Lang.getString(
				`ui.contact.${isMail ? 'email' : 'phone'}Placeholder`,
				null,
				isMail ? '[Reveal Email]' : '[Reveal Phone]'
			);
			isObfuscated = true;
		}

		const decoy = isMail
			? `<a href="mailto:trap@eric-lowry.com" class="sr-only" tabindex="-1" aria-hidden="true">Contact</a>\n`
			: '';
		const obfuscatedAttr = isObfuscated ? ' data-obfuscated-text="true"' : '';
		const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';

		return `${decoy}<a href="#" class="protected-link" data-enc="${valueData.encoded}" data-text-enc="${textData.encoded}" data-type="${isMail ? 'mailto' : 'tel'}"${obfuscatedAttr}${titleAttr} data-nosnippet>${displayText}</a>`;
	}

	/**
	 * @returns {Object} the custom renderer object for marked.js.
	 * @private
	 */
	static #getMarkedRenderer() {
		return {
			/**
			 * Custom renderer for links, handling email and phone obfuscation.
			 * @param {Object} token - The marked token for the link.
			 * @returns {string|boolean} the rendered HTML for the link, or false to fall back.
			 */
			link(token) {
				const { href, title, text } = token;
				if (href && (href.startsWith('mailto:') || href.startsWith('tel:'))) {
					return Obfuscator.#buildProtectedLink(href, text, title);
				}

				return false;
			},
		};
	}

	/**
	 * Injects CSS required for rendering unobfuscated contact information via pseudo-elements.
	 * @private
	 */
	static #injectStyles() {
		if (document.getElementById('obfuscator-styles')) {
			return;
		}

		const style = document.createElement('style');
		style.id = 'obfuscator-styles';
		style.textContent = `
			.rendered-contact-email::before { content: attr(data-p1); }
			.rendered-contact-email::after { content: "@" attr(data-p2); }
			.rendered-contact-tel::before { content: attr(data-p1); }
			.rendered-contact-tel::after { content: attr(data-p2); }
		`;
		document.head.appendChild(style);
	}

	/**
	 * Extracts the decoding logic to be reusable.
	 * @param {HTMLAnchorElement} link - The anchor element containing the obfuscated data.
	 * @private
	 */
	static #decodeLink(link) {
		if (link.href.startsWith('mailto:') || link.href.startsWith('tel:')) {
			return;
		}

		const encodedHref = link.getAttribute('data-enc');
		const type = link.getAttribute('data-type') || 'mailto';
		const encodedText = link.getAttribute('data-text-enc');

		if (encodedHref) {
			try {
				const value = Obfuscator.deobfuscate(encodedHref);
				link.href = `${type}:${value}`;

				Obfuscator.#injectStyles();

				if (link.dataset.obfuscatedText === 'true') {
					link.textContent = '';

					if (type === 'mailto') {
						const [user, domain] = value.split('@');
						link.classList.add('rendered-contact-email');
						link.setAttribute('data-p1', user);
						link.setAttribute('data-p2', domain);
					} else {
						let prefix = '';
						let rest = value;

						if (value.includes(' ')) {
							const phoneParts = value.split(' ');
							prefix = phoneParts.shift();
							rest = phoneParts.join(' ');
						} else {
							const match = value.match(/^(\+\d{1,3})(.*)$/);
							if (match) {
								prefix = match[1];
								rest = match[2];
							}
						}

						link.classList.add('rendered-contact-tel');
						link.setAttribute('data-p1', prefix);
						link.setAttribute('data-p2', rest);
					}
					link.removeAttribute('data-obfuscated-text');
				} else if (encodedText) {
					link.textContent = Obfuscator.deobfuscate(encodedText);
				}

				link.classList.remove('protected-link');

				if (import.meta.env.PROD) {
					link.removeAttribute('data-enc');
					link.removeAttribute('data-text-enc');
					link.removeAttribute('data-type');
				}
			} catch {
				console.error('Failed to decode contact information');
			}
		}
	}

	/**
	 * Obfuscates a string.
	 * @param {string} str - The string to obfuscate.
	 * @returns {string} The obfuscated string.
	 */
	static obfuscate(str) {
		if (!str) {
			return '';
		}

		try {
			const key = Obfuscator.#generateKey(4);
			const cipher = Obfuscator.#xor(encodeURIComponent(str), key);
			const payload = key + cipher;

			let output = btoa(payload);
			output = Obfuscator.#reverse(output);
			output = Obfuscator.#rot13(output);
			output = btoa(output);

			return output;
		} catch (e) {
			console.error('Obfuscation failed:', e);
			return str;
		}
	}

	/**
	 * Deobfuscates a string.
	 * @param {string} str - The string to deobfuscate.
	 * @returns {string} The deobfuscated string.
	 */
	static deobfuscate(str) {
		if (!str) {
			return '';
		}

		try {
			let output = atob(str);
			output = Obfuscator.#rot13(output);
			output = Obfuscator.#reverse(output);
			output = atob(output);

			const key = output.substring(0, 4);
			const cipher = output.substring(4);

			output = Obfuscator.#xor(cipher, key);

			return decodeURIComponent(output);
		} catch {
			return str;
		}
	}

	/**
	 * Extracts and decodes statically encrypted markdown strings.
	 * @param {string} input - The raw string from the markdown file.
	 * @returns {string} The raw, unencrypted string (or the original input if no prefix is found).
	 */
	static resolveStorageCipher(input) {
		const PREFIX = '@@ENC@@';

		if (input && typeof input === 'string' && input.startsWith(PREFIX)) {
			const encryptedPayload = input.substring(PREFIX.length);
			return Obfuscator.deobfuscate(encryptedPayload);
		}
		return input;
	}

	/**
	 * Generates the marked.js extension configuration object.
	 * Used to parse zero-width space delimited text and securely encode it.
	 * @returns {Object} an object containing both extensions and a renderer.
	 */
	static getMarkedExtension() {
		return {
			extensions: Obfuscator.#getMarkedExtensions(),
			renderer: Obfuscator.#getMarkedRenderer(),
		};
	}

	/**
	 * Decodes payloads and renders entities into the target container element post-injection.
	 * @param {HTMLElement} containerElement - The container element to process.
	 * @returns {void} nothing
	 */
	static processDomElements(containerElement) {
		if (!containerElement) {
			return;
		}

		if (navigator.webdriver) {
			return;
		}

		const elements = containerElement.querySelectorAll(Obfuscator.TARGET_SELECTOR);

		if (typeof navigator !== 'undefined') {
			const isCrawler = /bot|crawler|spider|crawling|slurp|yandex/i.test(
				navigator.userAgent || ''
			);
			if (isCrawler) {
				for (let i = 0; i < elements.length; i++) {
					elements[i].removeAttribute('data-payload');
				}
				return;
			}
		}

		for (let i = 0; i < elements.length; i++) {
			const el = elements[i];
			const payload = el.getAttribute('data-payload');

			if (payload) {
				el.innerHTML = Obfuscator.deobfuscate(payload);
				if (import.meta.env.DEV) {
					continue;
				}
				el.removeAttribute('data-payload');
				el.classList.remove('obfuscated-content');
			}
		}
	}

	/**
	 * Decodes and restores obfuscated mailto or tel links upon user interaction.
	 * @param {Event} event - The focus or mouseover event.
	 */
	static restoreProtectedLink(event) {
		const target = event?.target;
		if (!target || typeof target.closest !== 'function') {
			return;
		}

		const link = target.closest('.protected-link');
		if (!link) {
			return;
		}

		// On touch devices (no hover capability), the first tap reveals, and the second tap clicks.
		const canHover = window.matchMedia('(hover: hover)').matches;
		if ((event.type === 'mouseover' || event.type === 'focus') && !canHover) {
			return;
		}

		if (link.href.startsWith('mailto:') || link.href.startsWith('tel:')) {
			return;
		}

		// First click reveals and prevents navigation; subsequent clicks navigate normally.
		if (event.type === 'click') {
			event.preventDefault();
		}

		Obfuscator.#decodeLink(link);
	}

	/**
	 * Finds all remaining protected links on the page and decodes them.
	 * Designed to be hooked to the browser's 'beforeprint' event.
	 */
	static revealAllForPrint() {
		const links = document.querySelectorAll('.protected-link');
		for (let i = 0; i < links.length; i++) {
			Obfuscator.#decodeLink(links[i]);
		}
	}
}
