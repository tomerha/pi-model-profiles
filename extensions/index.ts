import {
	type ExtensionAPI,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { registerProfiles } from "../src/selection.ts";

export default function modelProfiles(pi: ExtensionAPI) {
	registerProfiles(pi, getAgentDir());
}
