/**
 * Apply per-directory default model, provider, and thinking level.
 *
 * On session start, walks up from the working directory looking for the nearest
 * ancestor `.pi/settings.json` that sets `defaultProvider`, `defaultModel`, or
 * `defaultThinkingLevel`, and applies it. Missing values fall back to the global
 * `~/.pi/agent/settings.json`. No status line, no notifications.
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
	type ExtensionAPI,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";

type ThinkingLevel = ReturnType<ExtensionAPI["getThinkingLevel"]>;

interface PiSettings {
	defaultProvider?: string;
	defaultModel?: string;
	defaultThinkingLevel?: ThinkingLevel;
}

function readSettings(settingsPath: string): PiSettings | undefined {
	try {
		return JSON.parse(readFileSync(settingsPath, "utf-8")) as PiSettings;
	} catch (error) {
		console.error(`[model-scope] Failed to parse ${settingsPath}:`, error);
		return undefined;
	}
}

function hasScopedSettings(
	settings: PiSettings | undefined,
): settings is PiSettings {
	return Boolean(
		settings?.defaultProvider ||
			settings?.defaultModel ||
			settings?.defaultThinkingLevel,
	);
}

function loadGlobalSettings(): PiSettings {
	const settingsPath = path.join(getAgentDir(), "settings.json");
	if (!existsSync(settingsPath)) return {};
	return readSettings(settingsPath) ?? {};
}

function findNearestScopedSettings(startDir: string): PiSettings | undefined {
	const homeDir = path.resolve(homedir());
	let currentDir = path.resolve(startDir);

	while (true) {
		const settingsPath = path.join(currentDir, ".pi", "settings.json");
		if (existsSync(settingsPath)) {
			const settings = readSettings(settingsPath);
			if (hasScopedSettings(settings)) return settings;
		}

		const parentDir = path.dirname(currentDir);
		if (currentDir === homeDir || currentDir === parentDir) return undefined;
		currentDir = parentDir;
	}
}

function buildEffectiveSettings(
	globalSettings: PiSettings,
	scopedSettings: PiSettings,
): PiSettings {
	return {
		defaultProvider:
			scopedSettings.defaultProvider ?? globalSettings.defaultProvider,
		defaultModel: scopedSettings.defaultModel ?? globalSettings.defaultModel,
		defaultThinkingLevel:
			scopedSettings.defaultThinkingLevel ??
			globalSettings.defaultThinkingLevel,
	};
}

export default function modelScopeExtension(pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		const scopedSettings = findNearestScopedSettings(ctx.cwd);
		if (!scopedSettings) return;

		const effectiveSettings = buildEffectiveSettings(
			loadGlobalSettings(),
			scopedSettings,
		);

		if (
			effectiveSettings.defaultThinkingLevel &&
			pi.getThinkingLevel() !== effectiveSettings.defaultThinkingLevel
		) {
			pi.setThinkingLevel(effectiveSettings.defaultThinkingLevel);
		}

		if (!effectiveSettings.defaultModel) return;

		const availableModels = await ctx.modelRegistry.getAvailable();
		let targetModel: (typeof availableModels)[number] | undefined;

		if (effectiveSettings.defaultProvider) {
			targetModel =
				availableModels.find(
					(model) =>
						model.provider === effectiveSettings.defaultProvider &&
						model.id === effectiveSettings.defaultModel,
				) ??
				ctx.modelRegistry.find(
					effectiveSettings.defaultProvider,
					effectiveSettings.defaultModel,
				);
		} else {
			const matchingModels = availableModels.filter(
				(model) => model.id === effectiveSettings.defaultModel,
			);
			if (matchingModels.length === 1) targetModel = matchingModels[0];
		}

		if (!targetModel) return;

		const alreadySelected =
			ctx.model?.provider === targetModel.provider &&
			ctx.model?.id === targetModel.id;
		if (!alreadySelected) await pi.setModel(targetModel);
	});
}
