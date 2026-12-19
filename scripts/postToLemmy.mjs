import fs from 'fs';
import { stdin as input, stdout as output } from 'process';
import * as readline from 'readline/promises';

import { Log } from './logger.mjs';

/**
 * @typedef {Object} LemmyCommunity
 * @property {string} name - The federated community handle (e.g., 'webdev@programming.dev').
 * @property {number} id - The integer community ID on the target Lemmy instance.
 * @property {string} [notes=''] - Actionable posting rules or scope constraints for the community.
 */

/**
 * Handles the interactive synchronization of blog posts to Lemmy communities.
 */
class LemmySynchronizer {
	/**
	 * @type {readline.Interface|null}
	 * @private
	 */
	#readlineInterface = null;

	/**
	 * @type {boolean}
	 * @private
	 */
	#isDryRun = false;

	constructor() {
		this.#readlineInterface = readline.createInterface({ input, output });
		this.#isDryRun = process.argv.includes('--dry-run');
	}

	/**
	 * @returns {string} The path to the blog index JSON file.
	 * @constant
	 */
	static get BLOG_INDEX_FILE() {
		return 'public/content/blog-index.json';
	}

	/**
	 * @returns {string} The path to the sync history file.
	 * @constant
	 */
	static get HISTORY_FILE() {
		return 'lemmy-history.json';
	}

	/**
	 * @returns {string} The website's production base URL.
	 * @constant
	 */
	static get BASE_URL() {
		return 'https://eric-lowry.com';
	}

	/**
	 * @returns {string} The API endpoint URL to create a post on Lemmy.
	 * @constant
	 */
	static get LEMMY_API_URL() {
		return 'https://lemmy.zip/api/v3/post';
	}

	/**
	 * @returns {Object<string, Array<LemmyCommunity>>} Configured Lemmy community mappings grouped by language code.
	 * @constant
	 */
	static get COMMUNITIES() {
		return {
			en_US: [
				{
					name: 'blogging@programming.dev',
					id: 268897,
					notes: 'CS or general personal blogs welcome; limit self-promo to 1–2x/week.',
				},
				{
					name: 'blogs@lemmy.ml',
					id: 963583,
					notes: 'Specifically for submitting links to your own blog.',
				},
				{
					name: 'webdev@programming.dev',
					id: 2714,
					notes: 'Web dev only; crossposting encouraged; append [YYYY] to title if >2 years old.',
				},
				{
					name: 'webdev@lemmy.world',
					id: 1019480,
				},
				{
					name: 'programming@beehaw.org',
					id: 52,
					notes: 'Programming and coding topics.',
				},
				{
					name: 'technology@beehaw.org',
					id: 14,
					notes: 'Tech news, innovations, challenges, and tech/society intersections (not pure devblogs).',
				},
				{
					name: 'frontend@lemmy.ml',
					id: 30333,
					notes: 'Frontend web development resources and discussion.',
				},
				{
					name: 'javascript@programming.dev',
					id: 4799,
				},
				{
					name: 'javascript@lemmy.ml',
					id: 12702,
					notes: 'JS, ECMAScript, and JS runtimes/programs (e.g., Node.js).',
				},
				{
					name: 'markdown@lemmy.ca',
					id: 396962,
					notes: 'Markdown flavors, utilities, editors, and converters.',
				},
				{
					name: 'markdown@piefed.social',
					id: 1845477,
					notes: 'Markdown editors, CMSs, static site generators, viewers, and general Markdown.',
				},
				{
					name: 'css@programming.dev',
					id: 4804,
				},
				{
					name: 'css@lemmy.ml',
					id: 1030061,
				},
				{
					name: 'obsidian@sh.itjust.works',
					id: 23337,
				},
				{
					name: 'obsidianmd@lemmy.world',
					id: 570,
				},
				{
					name: 'opensource@programming.dev',
					id: 190437,
					notes: 'Open-source software news, knowledge, and discussion.',
				},
				{
					name: 'opensourcegames@lemmy.ml',
					id: 14192,
					notes: 'FOSS/libre games only (avoid for proprietary portfolio/game posts).',
				},
				{
					name: 'opensource@lemmy.ml',
					id: 19,
					notes: 'Must be relevant to open-source software/ideology.',
				},
				{
					name: 'foss@beehaw.org',
					id: 8,
					notes: 'Strictly free and open-source software.',
				},
				{
					name: 'foss_gaming@lemmy.world',
					id: 1762,
					notes: 'STRICT: 100% libre code + libre media games only; NO blogspam (link direct to source).',
				},
				{
					name: 'gamedev@programming.dev',
					id: 4449,
				},
				{
					name: 'gamedev@lemmy.blahaj.zone',
					id: 3038,
					notes: 'Self-promo/devlogs welcome; if you posted recently, update previous post instead of re-posting.',
				},
				{
					name: 'gamedev@lemmy.ml',
					id: 36172,
				},
				{
					name: 'tabletop@beehaw.org',
					id: 23227,
					notes: 'Tabletop RPGs and board games only.',
				},
			],
			fr_FR: [
				{
					name: 'technologie@jlai.lu',
					id: 70243,
					notes: 'FR only; code/project sharing welcome; NO commercial intent/proprietary software promo; no AI slop.',
				},
				{
					name: 'opensource@jlai.lu',
					id: 191103,
				},
				{
					name: 'forumlibre@jlai.lu',
					id: 108354,
					notes: 'Casual/positive daily life, TIL, personal projects & illustrations; avoid politics/negativity.',
				},
				{
					name: 'france@jlai.lu',
					id: 6678,
					notes: 'Must relate to France or French people (multilingual posts allowed; avoid paywalls/spam).',
				},
				{
					name: 'interessant@jlai.lu',
					id: 437540,
					notes: 'Science, history, TIL/curiosities (NO news). EN links allowed, but set post language to FR.',
				},
			],
		};
	}

	/**
	 * Initializes and runs the interactive synchronization process.
	 * @returns {Promise<void>} Resolves when all pending posts have been processed.
	 */
	async init() {
		try {
			if (this.#isDryRun) {
				Log.info(
					'\n=================================================\n DRY RUN MODE ACTIVATED - NO DATA WILL BE SAVED\n================================================='
				);
			}

			if (!process.env.LEMMY_JWT) {
				Log.error('Error: LEMMY_JWT environment variable is missing.');
				return;
			}

			const history = this.#loadHistory();

			if (!fs.existsSync(LemmySynchronizer.BLOG_INDEX_FILE)) {
				Log.error('Error: Blog index not found. Run generateBlog.mjs first.');
				return;
			}

			const allPosts = JSON.parse(
				fs.readFileSync(LemmySynchronizer.BLOG_INDEX_FILE, 'utf-8')
			);
			const newPosts = allPosts.filter((post) => {
				return !history.includes(post.date);
			});

			if (newPosts.length === 0) {
				Log.info('\nNo new posts to sync to Lemmy.\n');
				return;
			}

			for (const post of newPosts) {
				await this.#processPost(post, history);
			}

			Log.success('\nSynchronization session complete.\n');
		} finally {
			// Guarantees readline closes, preventing the Windows terminal crash
			this.#readlineInterface.close();
		}
	}

	/**
	 * Formats and prints the numbered list of communities with any posting notes dimmed alongside each entry.
	 * @param {Array<LemmyCommunity>} communities - The list of communities for the post's language.
	 * @private
	 */
	#printCommunities(communities) {
		const maxIndexWidth = String(communities.length).length;
		const maxNameWidth = communities.reduce((max, community) => {
			return Math.max(max, community.name.length);
		}, 0);

		communities.forEach((community, index) => {
			const numberLabel = `${String(index + 1).padStart(maxIndexWidth, ' ')}.`;
			if (community.notes) {
				const paddedName = community.name.padEnd(maxNameWidth, ' ');
				console.log(`${numberLabel} ${paddedName}  \x1b[90m— ${community.notes}\x1b[0m`);
			} else {
				console.log(`${numberLabel} ${community.name}`);
			}
		});

		Log.info(`${'0'.padStart(maxIndexWidth, ' ')}. Skip this post completely`);
	}

	/**
	 * Processes a single post for interactive terminal posting.
	 * @param {Object} post - The blog post object containing title, date, and language.
	 * @param {Array<string>} history - The history array of previously posted dates.
	 * @returns {Promise<void>} Resolves when the post is published or skipped.
	 * @private
	 */
	async #processPost(post, history) {
		const availableCommunities = LemmySynchronizer.COMMUNITIES[post.language];

		Log.info(
			`\n==================================================\nNEW POST: ${post.title}\nLanguage: ${post.language}\n==================================================`
		);

		if (!availableCommunities || availableCommunities.length === 0) {
			console.log(`No communities configured for language '${post.language}'. Skipping.`);
			return;
		}

		this.#printCommunities(availableCommunities);

		const primaryInput = await this.#readlineInterface.question(
			`\nSelect PRIMARY community (0-${availableCommunities.length}, or #<id> for custom ID): `
		);

		let primaryCommunity = null;
		const trimmedPrimary = primaryInput.trim();

		if (trimmedPrimary.startsWith('#')) {
			const customId = parseInt(trimmedPrimary.slice(1), 10);
			if (!isNaN(customId) && customId > 0) {
				primaryCommunity = { name: `Community ID ${customId}`, id: customId };
			}
		} else {
			const primaryIndex = parseInt(trimmedPrimary, 10) - 1;
			if (
				!isNaN(primaryIndex)
				&& primaryIndex >= 0
				&& primaryIndex < availableCommunities.length
			) {
				primaryCommunity = availableCommunities[primaryIndex];
			}
		}

		if (!primaryCommunity) {
			Log.info('Skipping post...');
			return;
		}

		const crossInput = await this.#readlineInterface.question(
			'Select CROSSPOST communities (comma-separated list e.g., 1,3,#70243, or press Enter for none): '
		);

		const crossCommunities = [];
		const seenIds = new Set([primaryCommunity.id]);

		crossInput.split(',').forEach((entry) => {
			const trimmed = entry.trim();
			let community = null;

			if (trimmed.startsWith('#')) {
				const customId = parseInt(trimmed.slice(1), 10);
				if (!isNaN(customId) && customId > 0) {
					community = { name: `Community ID ${customId}`, id: customId };
				}
			} else {
				const index = parseInt(trimmed, 10) - 1;
				if (!isNaN(index) && index >= 0 && index < availableCommunities.length) {
					community = availableCommunities[index];
				}
			}

			if (community && !seenIds.has(community.id)) {
				seenIds.add(community.id);
				crossCommunities.push(community);
			}
		});

		const customBody = await this.#readMultiLine(
			'\nEnter a summary for this Lemmy post (write/paste markdown text, then type EOF on a new line and press Enter to submit): '
		);

		const postUrl = `${LemmySynchronizer.BASE_URL}/blog/${post.date}`;
		const customThumbnail = `${LemmySynchronizer.BASE_URL}/assets/images/blog/${post.date.replace(/-/g, '')}/poster.png`;

		const languageId = await this.#getLanguageId(post.language);

		try {
			Log.info(`\nPosting to primary: ${primaryCommunity.name}...`);
			await this.#postToCommunity(
				primaryCommunity.id,
				post.title,
				postUrl,
				customBody,
				languageId,
				customThumbnail
			);
			Log.success('Success!');
		} catch (error) {
			Log.error(`Failed primary post for ${post.title}:`, error.message);
			return;
		}

		for (const crossCommunity of crossCommunities) {
			Log.info('Waiting 3 seconds to avoid rate limits...');
			await this.#sleep(3000);

			try {
				Log.info(`Crossposting to: ${crossCommunity.name}...`);
				await this.#postToCommunity(
					crossCommunity.id,
					post.title,
					postUrl,
					customBody,
					languageId,
					customThumbnail
				);
				Log.success('Success!');
			} catch (error) {
				Log.error(`Failed to crosspost to ${crossCommunity.name}:`, error.message);
			}
		}

		history.push(post.date);
		this.#saveHistory(history);
	}

	/**
	 * Fetches the correct language ID from the Lemmy instance based on the post language code.
	 * @param {string} langCode - The blog language code (e.g., 'en_US', 'fr_FR').
	 * @returns {Promise<number|null>} The Lemmy language integer ID, or null if not found.
	 * @private
	 */
	async #getLanguageId(langCode) {
		const shortCode = langCode.split('_')[0];

		try {
			const response = await fetch('https://lemmy.zip/api/v3/site');
			const data = await response.json();
			const langMatch = data.all_languages.find((lang) => lang.code === shortCode);

			return langMatch ? langMatch.id : null;
		} catch (error) {
			Log.warn(`\nWarning: Could not fetch language ID for ${shortCode}:`, error.message);
			return null;
		}
	}

	/**
	 * Reads multi-line input from the terminal until EOF is entered on its own line.
	 * @param {string} promptText - The text to display to the user.
	 * @returns {Promise<string>} The multi-line user input value.
	 * @private
	 */
	#readMultiLine(promptText) {
		return new Promise((resolve) => {
			console.log(promptText);
			const lines = [];

			const onLine = (line) => {
				if (line.trim() === 'EOF') {
					this.#readlineInterface.removeListener('line', onLine);
					resolve(lines.join('\n'));
				} else {
					lines.push(line);
				}
			};

			this.#readlineInterface.on('line', onLine);
		});
	}

	/**
	 * Loads the history file if it currently exists on the file system.
	 * @returns {Array<string>} An array of dates that have already been posted.
	 * @private
	 */
	#loadHistory() {
		if (fs.existsSync(LemmySynchronizer.HISTORY_FILE)) {
			return JSON.parse(fs.readFileSync(LemmySynchronizer.HISTORY_FILE, 'utf-8'));
		}

		return [];
	}

	/**
	 * Saves the history array safely back to the file system.
	 * @param {Array<string>} history - The updated history array to save.
	 * @private
	 */
	#saveHistory(history) {
		if (this.#isDryRun) {
			Log.warn(
				`[DRY RUN] Skipped saving ${history.length} records to ${LemmySynchronizer.HISTORY_FILE}`
			);
			return;
		}

		fs.writeFileSync(LemmySynchronizer.HISTORY_FILE, JSON.stringify(history, null, 2));
	}

	/**
	 * Dispatches the HTTP POST request to the Lemmy API or logs it if in dry-run mode.
	 * @param {number} communityId - The target community integer ID.
	 * @param {string} title - The post title.
	 * @param {string} url - The URL of the blog post.
	 * @param {string} bodyText - The markdown body text for the post.
	 * @param {number|null} languageId - The language ID for the post.
	 * @param {string} customThumbnail - The URL for the custom thumbnail.
	 * @returns {Promise<Object>} The API response payload.
	 * @private
	 */
	async #postToCommunity(communityId, title, url, bodyText, languageId, customThumbnail) {
		const payload = {
			community_id: communityId,
			name: title,
			url: url,
		};

		if (bodyText && bodyText.trim() !== '') {
			payload.body = bodyText;
		}

		if (languageId !== null) {
			payload.language_id = languageId;
		}

		if (customThumbnail) {
			payload.custom_thumbnail = customThumbnail;
		}

		if (this.#isDryRun) {
			Log.info(`[DRY RUN] Would send POST to ${LemmySynchronizer.LEMMY_API_URL}`);
			Log.info(
				'[DRY RUN] Payload:',
				JSON.stringify({ ...payload, auth: '[REDACTED]' }, null, 2)
			);
			return { success: true, dryRun: true };
		}

		const response = await fetch(LemmySynchronizer.LEMMY_API_URL, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${process.env.LEMMY_JWT}`,
			},
			body: JSON.stringify(payload),
		});

		if (!response.ok) {
			const errorData = await response.json();
			throw new Error(JSON.stringify(errorData));
		}

		return response.json();
	}

	/**
	 * Pauses script execution for a specified duration to prevent API rate limiting.
	 * @param {number} milliseconds - The time to sleep in milliseconds.
	 * @returns {Promise<void>} Resolves after the specified delay.
	 * @private
	 */
	#sleep(milliseconds) {
		return new Promise((resolve) => {
			if (this.#isDryRun) {
				resolve();
				return;
			}
			setTimeout(resolve, milliseconds);
		});
	}
}

const synchronizer = new LemmySynchronizer();
synchronizer.init().catch((error) => {
	Log.error('Fatal synchronization error:', error);
	process.exit(1);
});
