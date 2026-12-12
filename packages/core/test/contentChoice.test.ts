import { describe, expect, it } from 'vitest';
import {
  choiceByType, choiceIncludes, choiceOfUnit, choiceText, forgetUnits, includedAnywhere, itemKey, keepUnitsWith, NO_CHOICE, NO_KEPT_CHOICES, readChoice, readKeptChoices, unitsIncluding, withChoice
} from '../src/contentChoice';

describe('what a person includes in a download', () => {
  it('starts with every type but videos', () => {
    expect(choiceByType(NO_CHOICE)).toEqual([
      { id: 'bible-text', on: true }, { id: 'bible-audio', on: true }, { id: 'guides', on: true }, { id: 'helps', on: true }, { id: 'videos', on: false }
    ]);
    expect(choiceIncludes(null, 'bible-audio', 'bsb')).toBe(true);
    expect(choiceIncludes(undefined, 'videos')).toBe(false);
  });

  it('leaves out a type this build does not know', () => {
    expect(choiceIncludes({ types: { holograms: true } }, 'holograms')).toBe(false);
  });

  it('lets one item differ from its type', () => {
    let choice = withChoice(NO_CHOICE, 'bible-audio', 'ulb', false);
    expect(choiceIncludes(choice, 'bible-audio', 'bsb')).toBe(true);
    expect(choiceIncludes(choice, 'bible-audio', 'ulb')).toBe(false);
    expect(choiceIncludes(choice, 'bible-audio')).toBe(true);
    // The same item's text is another switch.
    expect(choiceIncludes(choice, 'bible-text', 'ulb')).toBe(true);
    choice = withChoice(choice, 'videos', undefined, true);
    expect(choice).toEqual({ types: { videos: true }, items: { [itemKey('bible-audio', 'ulb')]: false } });
  });

  it("takes a type's items with the type's switch", () => {
    const one = withChoice(withChoice(NO_CHOICE, 'bible-audio', 'bsb', true), 'guides', 'fia', false);
    const off = withChoice(one, 'bible-audio', undefined, false);
    expect(choiceIncludes(off, 'bible-audio', 'bsb')).toBe(false);
    // Another type's item keeps its switch.
    expect(choiceIncludes(off, 'guides', 'fia')).toBe(false);
    expect(off.items).toEqual({ [itemKey('guides', 'fia')]: false });
  });

  it('reads a saved choice by its shape and drops the rest', () => {
    expect(readChoice({ types: { videos: true, 'Not A Type': true, guides: 'yes' }, items: { 'helps/aosn': false, nothing: true, '/x': true }, more: 1 }))
      .toEqual({ types: { videos: true }, items: { 'helps/aosn': false } });
    expect(readChoice('[]')).toEqual({});
    expect(readChoice(null)).toEqual({});
    // A type of a later build is kept as read, so a newer app finds it again.
    expect(readChoice({ types: { holograms: false } })).toEqual({ types: { holograms: false } });
  });

  it('says the same choice the same way whatever the order', () => {
    expect(choiceText({ types: { videos: true, guides: false } })).toBe(choiceText({ types: { guides: false, videos: true }, items: {} }));
    expect(choiceText(null)).toBe(choiceText({}));
  });
});

describe('the choice kept with each downloaded passage', () => {
  const audioOff = withChoice(NO_CHOICE, 'bible-audio', undefined, false);
  const videosOn = withChoice(NO_CHOICE, 'videos', undefined, true);

  it('keeps one choice once for a whole book', () => {
    const kept = keepUnitsWith(null, ['MAT.1', 'MAT.2', 'MAT.3'], audioOff);
    expect(kept.sets).toEqual([audioOff]);
    expect(kept.units).toEqual({ 'MAT.1': 0, 'MAT.2': 0, 'MAT.3': 0 });
    const more = keepUnitsWith(kept, ['LUK.1'], videosOn);
    expect(more.sets).toHaveLength(2);
    expect(choiceOfUnit(more, NO_CHOICE, 'MAT.2')).toEqual(audioOff);
    expect(choiceOfUnit(more, NO_CHOICE, 'LUK.1')).toEqual(videosOn);
  });

  it('follows the remembered choice for a passage with none of its own', () => {
    const kept = keepUnitsWith(null, ['MAT.1'], audioOff);
    expect(choiceOfUnit(kept, videosOn, 'ACT.1')).toEqual(videosOn);
    expect(choiceOfUnit(null, null, 'ACT.1')).toEqual(NO_CHOICE);
    // A passage named like something every object has is still only a passage.
    expect(choiceOfUnit(kept, videosOn, 'constructor')).toEqual(videosOn);
  });

  it('changes a kept book and drops a choice nothing names any more', () => {
    const kept = keepUnitsWith(keepUnitsWith(null, ['MAT.1', 'MAT.2'], audioOff), ['MAT.1', 'MAT.2'], videosOn);
    expect(kept.sets).toEqual([videosOn]);
    expect(forgetUnits(kept, ['MAT.1', 'MAT.2'])).toEqual({ sets: [], units: {} });
    expect(forgetUnits(kept, ['MAT.1']).units).toEqual({ 'MAT.2': 0 });
  });

  it('reads what was saved and drops an entry that names no choice', () => {
    expect(readKeptChoices({ sets: [audioOff, audioOff, 'x'], units: { a: 0, b: 1, c: 7, d: -1, e: 'no' } }))
      .toEqual({ sets: [audioOff], units: { a: 0, b: 0 } });
    expect(readKeptChoices(null)).toEqual({ sets: [], units: {} });
  });

  it('says which passages include a type or an item', () => {
    const kept = keepUnitsWith(keepUnitsWith(null, ['MAT.1'], audioOff), ['LUK.1'], withChoice(NO_CHOICE, 'bible-audio', 'ulb', false));
    const all = ['MAT.1', 'LUK.1', 'ACT.1'];
    expect(unitsIncluding(kept, NO_CHOICE, all, 'bible-audio', 'bsb')).toEqual(['LUK.1', 'ACT.1']);
    expect(unitsIncluding(kept, NO_CHOICE, all, 'bible-audio', 'ulb')).toEqual(['ACT.1']);
    expect(unitsIncluding(kept, videosOn, all, 'videos')).toEqual(['ACT.1']);
  });
});

describe('what anything on a device includes', () => {
  it('counts the remembered choice and the choice of any kept passage', () => {
    const noGuides = withChoice(NO_CHOICE, 'guides', undefined, false);
    const kept = keepUnitsWith(keepUnitsWith(NO_KEPT_CHOICES, ['u1'], withChoice(noGuides, 'videos', undefined, true)), ['u2'], withChoice(NO_CHOICE, 'bible-text', 'ulb', false));
    expect(includedAnywhere(noGuides, NO_KEPT_CHOICES, 'guides', 'fia')).toBe(false);
    // u2 was downloaded with its guides, so they are still wanted after the remembered choice dropped them.
    expect(includedAnywhere(noGuides, kept, 'guides', 'fia')).toBe(true);
    expect(includedAnywhere(noGuides, kept, 'videos')).toBe(true);
    expect(includedAnywhere(withChoice(NO_CHOICE, 'bible-text', 'ulb', false), keepUnitsWith(NO_KEPT_CHOICES, ['u2'], withChoice(NO_CHOICE, 'bible-text', 'ulb', false)), 'bible-text', 'ulb')).toBe(false);
    expect(includedAnywhere(null, null, 'videos')).toBe(false);
    expect(includedAnywhere(null, null, 'helps', 'notes')).toBe(true);
  });

  it('forgets the choice of a passage no longer kept', () => {
    const kept = forgetUnits(keepUnitsWith(NO_KEPT_CHOICES, ['u1'], withChoice(NO_CHOICE, 'videos', undefined, true)), ['u1']);
    expect(includedAnywhere(NO_CHOICE, kept, 'videos')).toBe(false);
  });
});
