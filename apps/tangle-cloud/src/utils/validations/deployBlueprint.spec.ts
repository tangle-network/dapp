import { describe, expect, it } from 'vitest';
import { deployBlueprintSchema } from './deployBlueprint';

const OPERATOR = '0x' + 'a'.repeat(40);
const CALLER = '0x' + 'b'.repeat(40);

const validInput = {
  instanceName: 'My service',
  instanceDuration: 24,
  durationUnit: 'hours',
  paymentMethod: 'shieldedCredits',
  creditCommitment: '0x01',
  permittedCallers: [CALLER],
  operators: [OPERATOR],
  paymentAmount: '',
};

const messagesFor = (input: Record<string, unknown>) => {
  const result = deployBlueprintSchema.safeParse({ ...validInput, ...input });
  const messages: Record<string, string> = {};
  for (const issue of result.success ? [] : result.error.issues) {
    // The first issue for a field is the one the form shows.
    messages[issue.path.join('.')] ??= issue.message;
  }
  return messages;
};

// The deploy page shows these messages under the fields, so each one must be
// written for a person rather than left to the validation library's default.
describe('deployBlueprintSchema messages', () => {
  it('accepts a complete form', () => {
    expect(messagesFor({})).toEqual({});
  });

  it('asks for an instance name', () => {
    expect(messagesFor({ instanceName: '' })).toEqual({
      instanceName: 'Enter an instance name',
    });
  });

  it('asks for a duration when the field is empty', () => {
    expect(messagesFor({ instanceDuration: undefined })).toEqual({
      instanceDuration: 'Enter a duration, or 0 for a perpetual service',
    });
  });

  it('rejects a negative duration', () => {
    expect(messagesFor({ instanceDuration: -1 })).toMatchObject({
      instanceDuration: 'Duration cannot be negative',
    });
  });

  it('explains the exposure range', () => {
    expect(
      messagesFor({ operatorExposurePercents: { [OPERATOR]: 101 } }),
    ).toEqual({
      [`operatorExposurePercents.${OPERATOR}`]:
        'Exposure must be a whole number from 1 to 100',
    });
  });
});
