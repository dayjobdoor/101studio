// The plugin's icon and the player buttons' icons, which Pi's icon set lacks.
import type { SVGProps } from "react";

export function StudioIcon(props: SVGProps<SVGSVGElement>) {
	return (
		<svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 0 24 24" width="1em" {...props}>
			<path d="M4 14h3v6H4zM10.5 4h3v16h-3zM17 9h3v11h-3z" />
		</svg>
	);
}

const drawn = (path: string) =>
	function Icon(props: SVGProps<SVGSVGElement>) {
		return (
			<svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 0 24 24" width="1em" {...props}>
				<path d={path} />
			</svg>
		);
	};
export const PlayIcon = drawn("M8 5v14l11-7z");
export const PauseIcon = drawn("M6 5h4v14H6zM14 5h4v14h-4z");
export const NextIcon = drawn("M6 6l8.5 6L6 18zM16 6h2v12h-2z");
