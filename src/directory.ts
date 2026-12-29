import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Profile } from "./profiles.ts";

interface Settings {
	defaultProvider?: string;
	defaultModel?: string;
	defaultThinkingLevel?: Profile["thinking"];
	modelProfiles?: {
		applyOnResume?: boolean;
		defaultProfile?: string;
		profiles?: Record<string, Profile>;
	};
}

function settingsAt(file: string): Settings {
	if (!existsSync(file)) return {};
	return JSON.parse(readFileSync(file, "utf8"));
}

export function globalSettings(agentDir: string) {
	const file = path.join(agentDir, "settings.json");
	return { ...settingsAt(file), file };
}

export function directorySettings(cwd: string): Settings & {
	file?: string;
	thinkingFile?: string;
} {
	const home = homedir();
	let dir = path.resolve(cwd);
	let defaultThinkingLevel: Settings["defaultThinkingLevel"];
	let thinkingFile: string | undefined;
	while (true) {
		const file = path.join(dir, ".pi", "settings.json");
		const settings = settingsAt(file);
		if (!defaultThinkingLevel && settings.defaultThinkingLevel) {
			defaultThinkingLevel = settings.defaultThinkingLevel;
			thinkingFile = file;
		}
		const hasModel =
			settings.defaultProvider !== undefined ||
			settings.defaultModel !== undefined;
		const hasProfile = settings.modelProfiles?.defaultProfile !== undefined;
		if (hasProfile && hasModel) {
			throw new Error(
				`${file}: defaultProfile conflicts with defaultProvider or defaultModel`,
			);
		}
		if (hasProfile || hasModel) {
			return { ...settings, file, defaultThinkingLevel, thinkingFile };
		}
		const parent = path.dirname(dir);
		if (dir === home || parent === dir) {
			return { defaultThinkingLevel, thinkingFile };
		}
		dir = parent;
	}
}

export function directoryModel(
	settings: Settings,
	global: Settings,
	ctx: ExtensionContext,
) {
	if (!settings.defaultModel && !settings.defaultProvider) return;
	const model = settings.defaultModel ?? global.defaultModel;
	const provider = settings.defaultProvider ?? global.defaultProvider;
	if (!model) throw new Error("Directory provider needs a defaultModel");
	let resolved = provider;
	if (!resolved) {
		const available = ctx.modelRegistry.getAvailable();
		const matches = available.filter((entry) => entry.id === model);
		if (matches.length !== 1) {
			throw new Error(`Directory model ${model} needs an explicit provider`);
		}
		resolved = matches[0].provider;
	}
	return {
		provider: resolved,
		model,
		thinking: settings.defaultThinkingLevel ?? global.defaultThinkingLevel,
	};
}
