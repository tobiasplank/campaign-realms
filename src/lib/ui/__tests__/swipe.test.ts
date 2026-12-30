/** How far a finger has to go to move between tabs (character sheet on phones) */
import { describe, expect, it } from 'vitest';
import { startsAtEdge, swipeDirection, swipeSteps, swipeTarget } from '../swipe';

const TABS = ['a', 'b', 'c', 'd', 'e'];
const SLOW = 600;

describe('swipeSteps', () => {
  it('does nothing before the finger went far enough', () => {
    expect(swipeSteps(-39, 390, SLOW)).toBe(0);
    expect(swipeSteps(39, 390, SLOW)).toBe(0);
  });

  it('goes on to the left and back to the right, further the longer the way', () => {
    expect(swipeSteps(-40, 390, SLOW)).toBe(1);
    expect(swipeSteps(40, 390, SLOW)).toBe(-1);
    expect(swipeSteps(-150, 390, SLOW)).toBe(2);
    expect(swipeSteps(-188, 390, SLOW)).toBe(3);
  });

  it('never skips a tab with a quick swipe', () => {
    expect(swipeSteps(-300, 390, 120)).toBe(1);
  });
});

describe('swipeTarget', () => {
  it('stops at the first and the last tab', () => {
    expect(swipeTarget(TABS, 'd', -340, 0, 390, SLOW)).toBe('e');
    expect(swipeTarget(TABS, 'b', 340, 0, 390, SLOW)).toBe('a');
    expect(swipeTarget(TABS, 'e', -100, 0, 390, SLOW)).toBeNull();
    expect(swipeTarget(TABS, 'a', 100, 0, 390, SLOW)).toBeNull();
  });

  it('leads nowhere when the finger went further up or down than sideways', () => {
    expect(swipeTarget(TABS, 'b', -55, 270, 390, SLOW)).toBeNull();
    expect(swipeTarget(TABS, 'b', -120, 60, 390, SLOW)).toBe('c');
  });

  it('leads nowhere from a tab that is not there', () => {
    expect(swipeTarget(TABS, 'x', -100, 0, 390, SLOW)).toBeNull();
  });
});

describe('what a finger does', () => {
  it('tells scrolling from swiping', () => {
    expect(swipeDirection(5, 5)).toBe('none');
    expect(swipeDirection(-20, 8)).toBe('sideways');
    expect(swipeDirection(14, 12)).toBe('other');
    expect(swipeDirection(2, 30)).toBe('other');
  });

  it('leaves the edges of the screen to the system', () => {
    expect(startsAtEdge(10, 390)).toBe(true);
    expect(startsAtEdge(385, 390)).toBe(true);
    expect(startsAtEdge(60, 390)).toBe(false);
  });
});
