import fs from 'fs/promises';
import { marked } from 'marked';
import * as markedAlertModule from 'marked-alert';
import { gfmHeadingId } from 'marked-gfm-heading-id';
import * as markedResponsiveImagesModule from 'marked-responsive-images';
import path from 'path';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

import { escapeHtml } from '../src/js/modules/core/sharedUtils.js';
import { injectIntoMain } from './buildUtils.mjs';
import { Log } from './logger.mjs';

/** @typedef {import('puppeteer-core').Browser} Browser */
/** @typedef {typeof import('../src/js/modules/markdown/obfuscator.js').Obfuscator} ObfuscatorType */

/**
 * Generates PDF files from markdown files located in the print directory. Configures marked.js natively to avoid loading unused frontend application logic into Node, and scrambles contact info against PDF scrapers using DOM fragmentation and zero-width characters.
 */
class PdfGenerator {
	/**
	 * @returns {string} The base directory for print files.
	 * @constant
	 */
	static get PRINT_DIR() {
		return path.resolve('public/print');
	}

	/**
	 * @returns {string} The output directory for PDF files.
	 * @constant
	 */
	static get OUTPUT_DIR() {
		return path.resolve('public');
	}

	/**
	 * @returns {string} The path to the HTML template used for PDF generation.
	 * @constant
	 */
	static get TEMPLATE_PATH() {
		return path.resolve('public/print/cv-template.html');
	}

	/**
	 * Decodes storage-encrypted payloads, parses numeric HTML entities into raw characters, and injects the epoch token.
	 * @param {string} encodedText - The raw or `@@ENC@@`-prefixed payload extracted from markdown.
	 * @param {ObfuscatorType} obfuscator - The frontend Obfuscator class imported via SSR.
	 * @returns {string} The decoded plain-text string.
	 * @private
	 */
	static #decodeEntitiesAndEpoch(encodedText, obfuscator) {
		if (!encodedText) {
			return '';
		}

		const cleanText = encodedText
			.replace(/^(?:&#8203;|\u200B)+|(?:&#8203;|\u200B)+$/g, '')
			.trim();

		let decoded = obfuscator.resolveStorageCipher(cleanText);

		decoded = decoded
			.replace(/&#(\d+);/g, (_match, decimal) => {
				return String.fromCodePoint(parseInt(decimal, 10));
			})
			.replace(/&#x([0-9a-f]+);/gi, (_match, hex) => {
				return String.fromCodePoint(parseInt(hex, 16));
			});

		if (decoded.includes(obfuscator.EPOCH_TOKEN)) {
			return decoded.split(obfuscator.EPOCH_TOKEN).join(Date.now().toString(36));
		}

		return decoded;
	}

	/**
	 * Scrambles text by injecting zero-width characters and fragmenting the string into randomized inline DOM elements so scrapers cannot read a continuous string.
	 * @param {string} text - The plain-text string to scramble.
	 * @returns {string} The scrambled HTML string.
	 * @private
	 */
	static #scrambleTextForPdf(text) {
		if (!text) {
			return '';
		}

		const wrappers = [
			(chunk) => {
				return `<span>${chunk}</span>`;
			},
			(chunk) => {
				return `<i class="obf-part">${chunk}</i>`;
			},
			(chunk) => {
				return `<em class="obf-part">${chunk}</em>`;
			},
			(chunk) => {
				return `<b class="obf-part">${chunk}</i>`.replace('</i>', '</b>');
			},
			(chunk) => {
				return `<strong class="obf-part">${chunk}</strong>`;
			},
		];

		const characters = Array.from(text);
		let scrambledHtml = '';
		let currentIndex = 0;

		while (currentIndex < characters.length) {
			const chunkSize = Math.floor(Math.random() * 5) + 1;
			const chunkChars = characters
				.slice(currentIndex, currentIndex + chunkSize)
				.map((character) => {
					return escapeHtml(character);
				});
			const spacedChunk = chunkChars.join('\u200B\u200C\u200D');
			const randomWrapper = wrappers[Math.floor(Math.random() * wrappers.length)];

			scrambledHtml += randomWrapper(spacedChunk);
			currentIndex += chunkSize;
		}

		return `<span class="protected-contact">${scrambledHtml}</span>`;
	}

	/**
	 * Instantiates the necessary marked extensions directly and overrides specific renderers to apply text scrambling for PDF-level obfuscation.
	 * @param {ObfuscatorType} obfuscator - The frontend Obfuscator class.
	 * @private
	 */
	static #setupMarkedForPdf(obfuscator) {
		marked.use(gfmHeadingId({ prefix: '_' }));

		const markedAlert = markedAlertModule.default || markedAlertModule.markedAlert;
		marked.use(
			markedAlert({
				variants: [
					{
						type: 'info',
						title: 'Info',
						icon: '<svg class="octicon octicon-info mr-2" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"></path></svg>',
					},
					{
						type: 'attention',
						title: 'Attention',
						icon: '<svg class="octicon octicon-alert mr-2" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"></path></svg>',
					},
					{
						type: 'astuce',
						title: 'Astuce',
						icon: '<svg class="octicon octicon-light-bulb mr-2" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z"></path></svg>',
					},
					{
						type: 'avertissement',
						title: 'Avertissement',
						icon: '<svg class="octicon octicon-stop mr-2" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"></path></svg>',
					},
					{ type: 'summary', title: 'Summary', icon: '' },
					{ type: 'résumé', title: 'Résumé', icon: '' },
				],
			})
		);

		const markedResponsiveImages =
			markedResponsiveImagesModule.default
			|| markedResponsiveImagesModule.markedResponsiveImages;
		marked.use(
			markedResponsiveImages({
				debug: false,
				sizes: '(max-width: 820px) 95vw, 820px',
				class: 'md-img',
				decoding: 'async',
				lazyLoadThreshold: '700',
			})
		);

		marked.use({
			extensions: [
				{
					name: obfuscator.EXTENSION_NAME,
					level: 'inline',
					/**
					 * Finds the starting index of the next zero-width obfuscation delimiter.
					 * @param {string} source - The markdown source string to scan.
					 * @returns {number|undefined} The starting index if found, otherwise undefined.
					 */
					start(source) {
						return source.match(/(?:&#8203;|\u200B)/)?.index;
					},
					/**
					 * Tokenizes text bounded by zero-width space delimiters.
					 * @param {string} source - The markdown source slice starting at the delimiter.
					 * @returns {Object|undefined} The parsed token object if matched, otherwise undefined.
					 */
					tokenizer(source) {
						const rule = /^(?:&#8203;|\u200B)(.*?)(?:&#8203;|\u200B)/;
						const match = rule.exec(source);

						if (match) {
							return {
								type: obfuscator.EXTENSION_NAME,
								raw: match[0],
								text: match[1],
							};
						}
					},
					/**
					 * Decodes and scrambles the obfuscated token into fragmented HTML for PDF rendering.
					 * @param {Object} token - The matched obfuscator token.
					 * @returns {string} The scrambled HTML output.
					 */
					renderer(token) {
						const decodedText = PdfGenerator.#decodeEntitiesAndEpoch(
							token.text,
							obfuscator
						);

						return PdfGenerator.#scrambleTextForPdf(decodedText);
					},
				},
			],
			renderer: {
				/**
				 * Intercepts mailto and tel links to decode storage ciphers and scramble contact text for PDF output.
				 * @param {Object} token - The marked link token.
				 * @returns {string|boolean} The scrambled HTML string for contact links, or false to use the default renderer.
				 */
				link(token) {
					const { href, text } = token;

					if (href && (href.startsWith('mailto:') || href.startsWith('tel:'))) {
						const rawTarget =
							text && text.trim()
								? text.replace(/<[^>]*>?/gm, '')
								: href.replace(/^(?:mailto|tel):/i, '');
						const decodedText = PdfGenerator.#decodeEntitiesAndEpoch(
							rawTarget,
							obfuscator
						);

						return PdfGenerator.#scrambleTextForPdf(decodedText);
					}

					return false;
				},
			},
		});
	}

	/**
	 * Generates the header template for the PDF.
	 * @param {string} lang - The language code (e.g., 'en_US').
	 * @returns {string} The HTML string for the header.
	 * @private
	 */
	static #getHeaderTemplate(lang) {
		const title =
			lang === 'fr_FR' ? 'Eric Lowry — Curriculum Vitae' : 'Eric Lowry — Curriculum Vitae';
		return `
			<div style="font-size: 8pt; font-family: sans-serif; width: 100%; text-align: right; padding-right: 15mm; color: #777;">
				${title}
			</div>
		`;
	}

	/**
	 * Generates the footer template for the PDF.
	 * @param {string} lang - The language code (e.g., 'en_US').
	 * @returns {string} The HTML string for the footer.
	 * @private
	 */
	static #getFooterTemplate(lang) {
		const pageText = lang === 'fr_FR' ? 'Page' : 'Page';
		const ofText = lang === 'fr_FR' ? 'sur' : 'of';
		return `
			<div style="font-size: 8pt; font-family: sans-serif; width: 100%; text-align: center; color: #777;">
				${pageText} <span class="pageNumber"></span> ${ofText} <span class="totalPages"></span>
			</div>
		`;
	}

	/**
	 * Processes a specific markdown file and exports it to PDF.
	 * @param {string} lang - The language code.
	 * @param {string} filename - The markdown filename.
	 * @param {string} baseHtml - The raw HTML template string.
	 * @param {Browser} browser - The active Puppeteer browser instance.
	 * @returns {Promise<void>} Resolves when the PDF file has been written and temporary files cleaned up.
	 * @private
	 */
	static async #processFile(lang, filename, baseHtml, browser) {
		const mdPath = path.join(PdfGenerator.PRINT_DIR, lang, filename);
		const rawMd = await fs.readFile(mdPath, 'utf-8');
		const htmlContent = marked.parse(rawMd);
		const finalHtml = injectIntoMain(baseHtml, htmlContent);

		const tempPath = path.join(PdfGenerator.PRINT_DIR, 'temp_print.html');
		await fs.writeFile(tempPath, finalHtml, 'utf-8');

		const page = await browser.newPage();

		await page.goto('http://localhost:5174/print/temp_print.html', {
			waitUntil: 'networkidle0',
		});

		const pdfFilename = filename.replace('.md', `-${lang}.pdf`);
		const pdfPath = path.join(PdfGenerator.OUTPUT_DIR, pdfFilename);

		await page.pdf({
			path: pdfPath,
			format: 'A4',
			tagged: true,
			printBackground: true,
			margin: {
				top: '20mm',
				bottom: '20mm',
				left: '15mm',
				right: '15mm',
			},
			displayHeaderFooter: true,
			headerTemplate: PdfGenerator.#getHeaderTemplate(lang),
			footerTemplate: PdfGenerator.#getFooterTemplate(lang),
		});

		await page.close();
		await fs.unlink(tempPath);
		Log.success(`Generated PDF: ${lang}/${pdfFilename}`);
	}

	/**
	 * Executes the PDF generation sequence across all localized print directories.
	 * @returns {Promise<void>} Resolves when all localized PDFs have been generated and servers closed.
	 */
	static async run() {
		Log.info('\nStarting local Vite server for PDF rendering...');

		const vite = await createServer({
			server: { port: 5174 },
			configFile: path.resolve('vite.config.js'),
		});
		await vite.listen();

		let baseHtml;
		try {
			baseHtml = await fs.readFile(PdfGenerator.TEMPLATE_PATH, 'utf-8');
		} catch {
			Log.error(`Template not found at ${PdfGenerator.TEMPLATE_PATH}`);
			await vite.close();
			return;
		}

		let browser;
		try {
			browser = await puppeteer.launch({
				channel: 'chrome',
				headless: true,
			});
		} catch (error) {
			Log.error(
				`Could not launch local browser. Ensure Google Chrome is installed. ${error.message}`
			);
			await vite.close();
			return;
		}

		try {
			const { Obfuscator } = await vite.ssrLoadModule(
				'/src/js/modules/markdown/obfuscator.js'
			);

			PdfGenerator.#setupMarkedForPdf(Obfuscator);

			const items = await fs.readdir(PdfGenerator.PRINT_DIR, { withFileTypes: true });
			const langFolders = items.filter((item) => {
				return item.isDirectory();
			});

			for (const folder of langFolders) {
				const lang = folder.name;
				const langPath = path.join(PdfGenerator.PRINT_DIR, lang);
				const files = await fs.readdir(langPath);

				const mdFiles = files.filter((file) => {
					return file.endsWith('.md');
				});

				for (const mdFile of mdFiles) {
					await PdfGenerator.#processFile(lang, mdFile, baseHtml, browser);
				}
			}
		} catch (error) {
			Log.error(`PDF generation failed: ${error.message}`);
		} finally {
			if (browser) {
				await browser.close();
			}
			await vite.close();
		}
	}
}

PdfGenerator.run();
