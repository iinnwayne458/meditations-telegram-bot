export type LocaleCode = 'en';

export interface BotMessages {
  buttons: {
    reroll: string;
    save: string;
    unsave: string;
    saved: string;
    delete: string;
    back: string;
    prev: string;
    next: string;
  };
  commands: {
    startDescription: string;
    aboutDescription: string;
  };
  botProfile: {
    shortDescription: string;
    description: string;
  };
  savedList: {
    header: (total: number, page: number, totalPages: number) => string;
    empty: string;
  };
  toasts: {
    saved: (ref: string) => string;
    unsaved: (ref: string) => string;
    deleted: (ref: string) => string;
    notFound: string;
    invalidAction: string;
  };
  aboutText: string;
}

const EN_MESSAGES: BotMessages = {
  buttons: {
    reroll: 'Reroll',
    save: 'Save',
    unsave: 'Unsave',
    saved: 'Saved',
    delete: 'Delete',
    back: 'Back',
    prev: 'Prev',
    next: 'Next',
  },
  commands: {
    startDescription: 'Start or restore the reader',
    aboutDescription: 'Source text and license info',
  },
  botProfile: {
    shortDescription:
      'Random Ancient Greek passages from Marcus Aurelius (Leopold 1908, Perseus Digital Library, CC BY-SA 4.0).',
    description:
      'Reads random chapters from Marcus Aurelius’ Meditations (Τὰ εἰς ἑαυτόν) in Ancient Greek.\n\n' +
      'Source: Greek text edited by J. H. Leopold (Oxford, 1908), digitized by the Perseus Digital Library (https://www.perseus.tufts.edu/).\n' +
      'License: CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).\n' +
      'Modifications: Removed <del> deletions, kept <add> supplements, normalized quotes/whitespace/Unicode NFC, split 12.17/12.18, and excluded incomplete/corrupt/short chapters by default.',
  },
  savedList: {
    header: (total, page, totalPages) => `Saved (${total}) · Page ${page + 1}/${totalPages}`,
    empty: 'No saved passages yet.',
  },
  toasts: {
    saved: (ref) => `Saved ${ref}`,
    unsaved: (ref) => `Removed ${ref}`,
    deleted: (ref) => `Deleted ${ref}`,
    notFound: 'Passage not found.',
    invalidAction: 'Action no longer valid.',
  },
  aboutText:
    'Marcus Aurelius — Τὰ εἰς ἑαυτόν (Meditations)\n\n' +
    'Greek text edited by J. H. Leopold (Oxford, 1908), digitized by the Perseus Digital Library:\n' +
    'https://www.perseus.tufts.edu/\n\n' +
    'License: CC BY-SA 4.0\n' +
    'https://creativecommons.org/licenses/by-sa/4.0/\n\n' +
    'Modifications from source XML:\n' +
    '- Removed <del> editorial deletions; kept <add> supplements.\n' +
    '- Joined multi-section chapters with spaces; collapsed whitespace.\n' +
    '- Normalized apostrophes/quotes (ʼ → ’, ʽ → ‘) and Unicode NFC.\n' +
    '- Split merged 12.17 and 12.18 before "εἰς τὸ πᾶν ἀεὶ ὁρᾶν".\n' +
    '- Excluded 1.14 (missing word), ellipsis (. . .), obelus (†), and chapters under 40 characters from the default random pool.',
};

const DICTIONARY: Record<LocaleCode, BotMessages> = {
  en: EN_MESSAGES,
};

export function getMessages(locale: LocaleCode = 'en'): BotMessages {
  return DICTIONARY[locale] ?? EN_MESSAGES;
}
