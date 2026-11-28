// Screen-reader sentences for chat messages.
import { describe, it, expect } from '@jest/globals';
import { describeMessage, formatDuration } from '@/lib/chatA11y';

const t = { time: '14:05' };

describe('formatDuration', () => {
  it('formats m:ss', () => {
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(75)).toBe('1:15');
  });
});

describe('describeMessage', () => {
  it('reads a text message with the sender', () => {
    expect(describeMessage({ content: 'Where next?' }, { ...t, isMine: false, senderLabel: 'riya' })).toBe('riya: Where next?. 14:05.');
  });
  it('reads my media messages by kind', () => {
    expect(describeMessage({ content: null, message_type: 'voice', voice_duration_seconds: 12 }, { ...t, isMine: true })).toBe('You, voice message, 0:12. 14:05.');
    expect(describeMessage({ content: 'Sunset!', message_type: 'image' }, { ...t, isMine: true })).toBe('You, photo, "Sunset!". 14:05.');
    expect(describeMessage({ content: null, message_type: 'gallery', attachments: [1, 2, 3] }, { ...t, isMine: true })).toBe('You, 3 photos. 14:05.');
    expect(describeMessage({ content: null, message_type: 'spot', shared_spot_title: 'Ziro Valley' }, { ...t, isMine: false, senderLabel: 'Ana' })).toBe('Ana, shared spot, Ziro Valley. 14:05.');
  });
  it('mentions replies and sending state', () => {
    expect(describeMessage({ content: 'Yes', reply_to_sender_name: 'Ana', pending: true }, { ...t, isMine: true })).toBe('You replying to Ana: Yes. 14:05. Sending.');
    expect(describeMessage({ content: 'Hi', failed: true }, { ...t, isMine: true })).toBe('You: Hi. 14:05. Not sent.');
  });
});
