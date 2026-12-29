import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

export interface Profile {
	provider: string;
	model: string;
	thinking: ReturnType<ExtensionAPI["getThinkingLevel"]>;
}

export type Profiles = Map<string, Profile>;
const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export function readProfiles(agentDir: string): Profiles {
	const file = path.join(agentDir, "model-profiles.json");
	if (!existsSync(file)) return new Map();
	const data = JSON.parse(readFileSync(file, "utf8"));
	const profiles: Profiles = new Map();
	for (const [name, profile] of Object.entries<Profile>(data)) {
		if (
			!name.trim() ||
			typeof profile?.provider !== "string" ||
			!profile.provider.trim() ||
			typeof profile.model !== "string" ||
			!profile.model.trim() ||
			!levels.includes(profile.thinking)
		) {
			throw new Error(
				`Invalid profile '${name}' in ${file}: expected provider, model and thinking`,
			);
		}
		profiles.set(name, profile);
	}
	if (!profiles.size || Array.isArray(data))
		throw new Error(`Expected named profiles in ${file}`);
	return profiles;
}

export function matchingProfile(
	profiles: Profiles,
	provider: string,
	id: string,
) {
	for (const profile of profiles.values()) {
		if (profile.provider === provider && profile.model === id) return profile;
	}
}

export async function pickProfile(profiles: Profiles, ctx: ExtensionContext) {
	const branch = ctx.sessionManager.getBranch();
	let previous: string | undefined;
	for (let i = branch.length - 1; i >= 0; i--) {
		const entry = branch[i];
		if (entry.type === "message" && entry.message.role === "assistant") {
			previous = entry.message.provider;
			break;
		}
	}
	const choices = new Map<string, string>();
	for (const [name, profile] of profiles) {
		const suffix = previous === profile.provider ? " (previous provider)" : "";
		const label = `${name}   ${profile.provider}/${profile.model}   ${profile.thinking}${suffix}`;
		choices.set(label, name);
	}
	const choice = await ctx.ui.select("Choose a model profile", [
		...choices.keys(),
	]);
	return choice === undefined ? undefined : choices.get(choice);
}
