// Run with: npm test
// AI-written (see docs/ai-usage.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QUIET_MS,
  REST_MS,
  addPlaces,
  checkSubmission,
  decide,
  isComplete,
  isSellable,
  lastLook,
  questionId,
  questionKey,
  relatedTo,
  sourceProblem,
  wantsMore,
  type Answer,
  type Submission,
} from './answers.ts';

const valid = () => ({
  question: 'matcha spots with organic matcha',
  city: 'London',
  contributor: '0.0.12345',
  kind: 'cafe',
  criteria: ['organic_matcha'],
  places: [
    {
      name: 'Example Tea House',
      address: '1 Example Street, London E1 1AA',
      area: 'Shoreditch',
      website: null,
      claims: [
        {
          attribute: 'organic_matcha',
          value: 'yes: organic ceremonial matcha',
          source_url: 'https://example.com/menu',
          quote: 'We serve organic ceremonial matcha.',
        },
      ],
    },
  ],
});

test('the same question in other words has the same key', () => {
  const key = questionKey('matcha spots with organic matcha', 'London');
  assert.equal(questionKey('where can I drink organic matcha', 'london'), key);
  assert.equal(questionKey('Organic matcha', ' London '), key);
  assert.equal(questionKey('where can I eat pastel de nata', 'London'), questionKey('best pastel de nata', 'London'));
  assert.equal(questionKey("restaurants with a kids' menu", 'London'), questionKey('restaurant with kids menus', 'London'));
});

test('a different city or an extra requirement is a different question', () => {
  const key = questionKey('organic matcha', 'London');
  assert.notEqual(questionKey('organic matcha', 'Tokyo'), key);
  assert.notEqual(questionKey('vegan organic matcha', 'London'), key);
  assert.notEqual(questionKey('matcha', 'London'), key);
});

test('a question made only of filler words still gets a key and an id', () => {
  assert.notEqual(questionKey('where can I eat', 'London'), questionKey('where can I drink', 'London'));
  assert.match(questionId('where can I eat pastel de nata', 'London'), /^[a-z0-9-]+$/);
});

test('a well-formed answer is accepted', () => {
  const result = checkSubmission(valid());
  assert.equal(result.ok, true);
});

test('a fact without a source or a quote is rejected', () => {
  for (const field of ['source_url', 'quote'] as const) {
    const body = valid();
    body.places[0].claims[0][field] = '';
    assert.equal(checkSubmission(body).ok, false, field);
  }
  const body = valid();
  body.places[0].claims = [];
  assert.equal(checkSubmission(body).ok, false);
});

test('a fact about something the answer did not declare is rejected', () => {
  const body = valid();
  body.places[0].claims[0].attribute = 'free_wifi';
  const result = checkSubmission(body);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.problems.join(' '), /places\.0\.claims\.0\.attribute/);
});

test('sources that do not allow reuse, and non-web links, are rejected', () => {
  assert.equal(sourceProblem('https://example.com/menu'), null);
  assert.equal(sourceProblem('https://www.google.com/search?q=matcha'), null);
  for (const url of [
    'https://www.google.com/maps/place/x',
    'https://maps.google.co.uk/?cid=1',
    'https://www.yelp.com/biz/x',
    'https://www.tripadvisor.co.uk/x',
    'https://foursquare.com/v/x',
    'file:///etc/passwd',
    'not a url',
  ]) {
    assert.notEqual(sourceProblem(url), null, url);
  }
});

test('the contributor must be a Hedera account, and an answer needs at least one place', () => {
  assert.equal(checkSubmission({ ...valid(), contributor: 'alice' }).ok, false);
  assert.equal(checkSubmission({ ...valid(), places: [] }).ok, false);
  assert.equal(checkSubmission(null).ok, false);
});

// ── Answers built up place by place ─────────────────────────────────────────────────────────

const emptyAnswer = (): Answer => ({
  id: 'london-matcha-organic',
  question: 'organic matcha',
  city: 'London',
  kind: 'cafe',
  criteria: [],
  contributor: '0.0.12345',
  gathered_at: '2026-12-06T10:00:00.000Z',
  places: [],
});

const part = (name: string, source: string, more: boolean): Submission => {
  const result = checkSubmission({ ...valid(), more });
  assert.ok(result.ok);
  result.submission.places[0].name = name;
  result.submission.places[0].claims[0].source_url = source;
  return result.submission;
};

test('places are added one post at a time and the answer stays in progress until the last', () => {
  const answer = emptyAnswer();
  const now = new Date('2026-12-06T10:00:10.000Z');

  assert.deepEqual(addPlaces(answer, part('Tea House', 'https://a.example/menu', true), now).map((p) => p.id), ['london-matcha-organic-001']);
  assert.equal(isComplete(answer, now.getTime()), false);

  assert.equal(addPlaces(answer, part('Matcha Bar', 'https://b.example/menu', true), now)[0].id, 'london-matcha-organic-002');
  assert.equal(addPlaces(answer, part('Third Place', 'https://c.example/menu', false), now).length, 1);
  assert.equal(answer.places.length, 3);
  assert.equal(isComplete(answer, now.getTime()), true);
  assert.deepEqual(answer.criteria, ['organic_matcha']);
  assert.equal(answer.places[0].claims[0].contributor, '0.0.12345');
});

test('a place sent twice is merged: no duplicate place, the new source is kept', () => {
  const answer = emptyAnswer();
  addPlaces(answer, part('Tea House', 'https://a.example/menu', true));
  assert.equal(addPlaces(answer, part('TEA HOUSE!', 'https://other.example/review', true)).length, 0);
  assert.equal(addPlaces(answer, part('Tea House', 'https://a.example/menu', true)).length, 0);
  assert.equal(answer.places.length, 1);
  assert.equal(answer.places[0].claims.length, 2);
});

test('only the contributor who started an answer can add to it, and a finished answer takes no more', () => {
  const now = Date.parse('2026-12-06T10:01:00.000Z');
  const inProgress: Answer = { ...emptyAnswer(), complete: false, updated_at: '2026-12-06T10:00:30.000Z' };

  assert.equal(decide(null, '0.0.999', now), 'create');
  assert.equal(decide(inProgress, '0.0.12345', now), 'append');
  assert.equal(decide(inProgress, '0.0.999', now), 'not_yours');
  assert.equal(decide(emptyAnswer(), '0.0.12345', now), 'exists');
  // Gone quiet: it is treated as finished, for everyone.
  assert.equal(decide(inProgress, '0.0.12345', now + QUIET_MS), 'exists');
});

test('related answers: same city, shared words, never the question itself', () => {
  const stored: Answer[] = [
    { ...emptyAnswer(), question: 'matcha spots with organic matcha', city: 'London', places: [] },
    { ...emptyAnswer(), question: 'where can I eat pastel de nata', city: 'London' },
    { ...emptyAnswer(), question: 'organic matcha', city: 'Tokyo' },
  ];
  const related = relatedTo('organic matcha with wifi', 'London', stored);
  assert.deepEqual(related.map((r) => r.question), ['matcha spots with organic matcha']);
  assert.deepEqual(related[0].shared_words, ['matcha', 'organic']);
  assert.deepEqual(relatedTo('organic matcha', 'London', stored), []);
  assert.deepEqual(relatedTo('sourdough bakeries', 'London', stored), []);
});

// ── Topping up a finished answer ────────────────────────────────────────────────────────────

const FIRST = '0.0.12345';
const SECOND = '0.0.777';
const finished = (places: number): Answer => {
  const answer = emptyAnswer();
  for (let i = 0; i < places; i++) addPlaces(answer, part(`Place ${i}`, `https://a.example/${i}`, false), new Date(answer.gathered_at));
  return answer;
};
const soon = Date.parse('2026-12-06T10:30:00.000Z');

test('an answer wants more only when someone asked for more places than it has', () => {
  const answer = finished(3);
  assert.equal(wantsMore(answer, 3, soon), null);
  assert.equal(wantsMore(answer, 0, soon), null);
  assert.deepEqual(wantsMore(answer, 10, soon), { has: 3, wanted: 10, not_for: FIRST });
  assert.equal(wantsMore({ ...answer, complete: false, updated_at: '2026-12-06T10:29:30.000Z' }, 10, soon), null);
});

test('the next look has to come from a different contributor, until a day has passed', () => {
  const answer = finished(3);
  assert.equal(decide(answer, FIRST, soon, 10), 'wait');
  assert.equal(decide(answer, SECOND, soon, 10), 'top_up');
  assert.equal(decide(answer, SECOND, soon, 3), 'exists');
  assert.equal(decide(answer, FIRST, Date.parse(answer.gathered_at) + REST_MS, 10), 'top_up');
});

test('a top-up adds places and facts under the second contributor, and only it can continue', () => {
  const answer = finished(2);
  answer.adding = { contributor: SECOND, places_before: 2, facts_before: 2 };
  const submission = { ...part('Brand New', 'https://b.example/new', true), contributor: SECOND };
  assert.equal(addPlaces(answer, submission, new Date(soon)).length, 1);
  // Another source for a criterion a place found before the top-up already has is not added:
  // piling sources onto others' places would move their share of every read.
  addPlaces(answer, { ...part('Place 0', 'https://b.example/other', true), contributor: SECOND }, new Date(soon));

  assert.equal(answer.contributor, FIRST);
  assert.equal(answer.places[2].claims[0].contributor, SECOND);
  assert.deepEqual(answer.places[0].claims.map((claim) => claim.contributor), [FIRST]);
  assert.equal(decide(answer, SECOND, soon, 10), 'append');
  assert.equal(decide(answer, FIRST, soon, 10), 'not_yours');
});

test('after a look that added nothing the answer rests for a day; a look that added something does not', () => {
  const answer = finished(3);
  answer.looks = [{ contributor: SECOND, at: new Date(soon).toISOString(), added_places: 0, added_facts: 0 }];
  assert.equal(lastLook(answer).added, 0);
  assert.equal(wantsMore(answer, 10, soon + 60_000), null);
  assert.equal(decide(answer, FIRST, soon + 60_000, 10), 'exists');
  assert.deepEqual(wantsMore(answer, 10, soon + REST_MS), { has: 3, wanted: 10, not_for: null });

  answer.looks = [{ contributor: SECOND, at: new Date(soon).toISOString(), added_places: 2, added_facts: 2 }];
  assert.deepEqual(wantsMore(answer, 10, soon + 60_000), { has: 3, wanted: 10, not_for: SECOND });
  assert.equal(decide(answer, FIRST, soon + 60_000, 10), 'top_up');
});

test('an answer with 50 places never wants more', () => {
  assert.equal(wantsMore(finished(50), 50, soon), null);
});

test('a top-up may fill a missing criterion on an earlier place, but cannot add criteria of its own', () => {
  const answer = finished(1);
  answer.criteria.push('wifi');
  answer.adding = { contributor: SECOND, places_before: 1, facts_before: 1 };
  const filling = { ...part('Place 0', 'https://b.example/wifi', true), contributor: SECOND };
  filling.criteria = ['wifi'];
  filling.places[0].claims[0].attribute = 'wifi';
  addPlaces(answer, filling, new Date(soon));
  assert.deepEqual(answer.places[0].claims.map((claim) => [claim.attribute, claim.contributor]), [['organic_matcha', FIRST], ['wifi', SECOND]]);

  const own = { ...part('New Place', 'https://b.example/new', true), contributor: SECOND };
  own.criteria = ['rooftop'];
  own.places[0].claims[0].attribute = 'rooftop';
  addPlaces(answer, own, new Date(soon));
  assert.deepEqual(answer.criteria, ['organic_matcha', 'wifi']);
  assert.equal(answer.places.some((place) => place.name === 'New Place'), false);
});

test('a finished answer stays on sale while it is topped up', () => {
  const answer = finished(2);
  answer.adding = { contributor: SECOND, places_before: 2, facts_before: 2 };
  addPlaces(answer, { ...part('Brand New', 'https://b.example/new', true), contributor: SECOND }, new Date(soon));
  assert.equal(isComplete(answer, soon), false);
  assert.equal(isSellable(answer, soon), true);
  assert.equal(isSellable({ ...emptyAnswer(), complete: false, updated_at: new Date(soon).toISOString() }, soon), false);
});

test('questions in any script get distinct, non-empty, file-safe ids and keys', () => {
  const ids = [
    questionId('抹茶カフェ', '東京'),
    questionId('ラーメン', '東京'),
    questionId('кофейня с wifi', 'Москва'),
    questionId('пекарня с wifi', 'Москва'),
    questionId('???', 'London'),
  ];
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/);
  assert.equal(new Set(ids).size, ids.length);
  assert.notEqual(questionKey('кофейня с wifi', 'Москва'), questionKey('пекарня с wifi', 'Москва'));
  assert.notEqual(questionKey('cafes', 'Tromsø'), questionKey('cafes', 'Troms'));
  assert.equal(questionKey('cafes', 'Tromsø'), questionKey('cafes', 'Tromso'));
});

test('long questions that differ only near the end get different ids; short ones keep their readable id', () => {
  const long = 'warehouses to let with 10m clear height and EV charging and sprinklers and yard space and';
  assert.notEqual(questionId(`${long} zebra crossings`, 'United Kingdom'), questionId(`${long} zoning approval`, 'United Kingdom'));
  assert.equal(questionId('organic matcha', 'London'), 'london-matcha-organic');
});

test('places with non-Latin names are kept apart', () => {
  const answer = emptyAnswer();
  addPlaces(answer, part('抹茶館', 'https://a.example/1', true), new Date(soon));
  addPlaces(answer, part('茶房', 'https://a.example/2', true), new Date(soon));
  assert.equal(answer.places.length, 2);
});

test('plurals ending in -ies match their singular', () => {
  assert.equal(questionKey('bakeries with sourdough bread', 'London'), questionKey('bakery with sourdough bread', 'London'));
  assert.equal(questionKey('libraries open late', 'Berlin'), questionKey('library open late', 'Berlin'));
  assert.equal(questionKey('cinemas showing movies', 'Paris'), questionKey('cinema showing movie', 'Paris'));
  assert.equal(questionKey('cookies', 'Rome'), questionKey('cookie', 'Rome'));
  assert.equal(questionKey('pies', 'Leeds'), questionKey('pie', 'Leeds'));
  assert.equal(questionKey('bakeries with sourdough classes', 'London'), questionKey('bakery with a sourdough class', 'London'));
  assert.equal(questionKey('gift boxes', 'Oslo'), questionKey('gift box', 'Oslo'));
  assert.equal(questionKey('quiches', 'Lyon'), questionKey('quiche', 'Lyon'));
});
