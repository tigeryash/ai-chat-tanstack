// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolTipContainer } from "@/components/chat/input/tooltip-container";
import { AnimateIcon, useAnimateIconContext } from "./icon";

const originalMatchMedia = window.matchMedia;

// jsdom has no matchMedia or IntersectionObserver (Motion's useInView, behind AnimateIcon's ref).
// Full motion, so hover animations are allowed to start.
beforeEach(() => {
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	window.matchMedia = () =>
		({
			matches: false,
			addEventListener: () => {},
			removeEventListener: () => {},
		}) as unknown as MediaQueryList;
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	window.matchMedia = originalMatchMedia;
});

function ActiveProbe() {
	const { active } = useAnimateIconContext();
	return <span data-testid="active">{String(active)}</span>;
}

describe("AnimateIcon", () => {
	it("stops its hover animation under a tooltip trigger, which passes its own onMouseLeave", () => {
		// The voice button's audio lines loop forever while hovered; they kept going after the
		// pointer left because Base UI's onMouseLeave prop replaced AnimateIcon's.
		render(
			<ToolTipContainer Tip="Voice Chat">
				<AnimateIcon animateOnHover>
					<button type="button" aria-label="Voice Chat">
						<ActiveProbe />
					</button>
				</AnimateIcon>
			</ToolTipContainer>,
		);
		const wrapper = screen.getByRole("button", { name: "Voice Chat" })
			.parentElement as HTMLElement;

		fireEvent.mouseEnter(wrapper);
		expect(screen.getByTestId("active").textContent).toBe("true");

		fireEvent.mouseLeave(wrapper);
		expect(screen.getByTestId("active").textContent).toBe("false");
	});

	it("still calls a parent's own mouse and pointer handlers", () => {
		const onMouseEnter = vi.fn();
		const onMouseLeave = vi.fn();
		const onPointerDown = vi.fn();
		render(
			<AnimateIcon
				animateOnHover
				data-testid="wrapper"
				onMouseEnter={onMouseEnter}
				onMouseLeave={onMouseLeave}
				onPointerDown={onPointerDown}
			>
				<ActiveProbe />
			</AnimateIcon>,
		);
		const wrapper = screen.getByTestId("wrapper");

		fireEvent.mouseEnter(wrapper);
		fireEvent.pointerDown(wrapper);
		fireEvent.mouseLeave(wrapper);

		expect(onMouseEnter).toHaveBeenCalledOnce();
		expect(onPointerDown).toHaveBeenCalledOnce();
		expect(onMouseLeave).toHaveBeenCalledOnce();
		expect(screen.getByTestId("active").textContent).toBe("false");
	});
});
