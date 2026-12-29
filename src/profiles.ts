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

export function parseProfiles(
	data: Record<string, Profile> | undefined,
): Profiles {
	const profiles: Profiles = new Map();
	if (data === undefined) return profiles;
	const key = "modelProfiles.profiles";
	if (!data || Array.isArray(data) || !Object.keys(data).length)
		throw new Error(`Expected named profiles in ${key}`);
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
				`Invalid profile '${name}' in ${key}: expected provider, model and thinking`,
			);
		}
		profiles.set(name, profile);
	}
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
	const choices = new Map<string, string>();
	for (const [name, profile] of profiles) {
		const label = `${name}   ${profile.provider}/${profile.model}   ${profile.thinking}`;
		choices.set(label, name);
	}
	const choice = await ctx.ui.select("Choose a model profile", [
		...choices.keys(),
	]);
	return choice === undefined ? undefined : choices.get(choice);
}
