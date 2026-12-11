import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { ChatHistoryService, titleFrom } from './chat-history.service';

describe('titleFrom', () => {
  it('uses the first line of the first message', () => {
    expect(titleFrom('  How do I sort an array?\nI use JavaScript.')).toBe('How do I sort an array?');
  });

  it('collapses whitespace and falls back for empty text', () => {
    expect(titleFrom('a   b\tc')).toBe('a b c');
    expect(titleFrom('   ')).toBe('New chat');
  });

  it('shortens long titles on a word boundary', () => {
    const title = titleFrom('Explain the difference between processes and threads in modern operating systems please');
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith('…')).toBeTrue();
    expect(title).toBe('Explain the difference between processes and threads in…');
  });
});

describe('ChatHistoryService.rename', () => {
  let updates: unknown[];
  let error: { message: string; code?: string } | null;
  let service: ChatHistoryService;

  beforeEach(() => {
    updates = [];
    error = null;
    // Minimal stand-in for the supabase-js query builder: from().update().eq().
    const db = {
      from: () => ({
        update: (values: unknown) => ({
          eq: async () => {
            updates.push(values);
            return { error };
          },
        }),
      }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { db } }] });
    service = TestBed.inject(ChatHistoryService);
    service.conversations.set([{ id: 'a', title: 'Old', updatedAt: '' }]);
  });

  it('saves a cleaned-up title and updates the list', async () => {
    expect(await service.rename('a', '  New   title ')).toBe('New title');
    expect(updates).toEqual([{ title: 'New title' }]);
    expect(service.conversations()[0]!.title).toBe('New title');
  });

  it('rejects empty and over-long titles without calling the database', async () => {
    await expectAsync(service.rename('a', '   ')).toBeRejectedWithError(/empty/);
    await expectAsync(service.rename('a', 'x'.repeat(121))).toBeRejectedWithError(/120/);
    expect(updates).toEqual([]);
  });

  it('keeps the old title when the database refuses', async () => {
    error = { message: 'permission denied' };
    await expectAsync(service.rename('a', 'New')).toBeRejectedWithError('Could not rename this conversation.');
    expect(service.conversations()[0]!.title).toBe('Old');
  });
});
