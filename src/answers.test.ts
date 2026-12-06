// Run with: npm test
// AI-written (see docs/ai-usage.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QUIET_MS,
  addPlaces,
  checkSubmission,
  decide,
  isComplete,
  questionId,
  questionKey,
  relatedTo,
  sourceProblem,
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
