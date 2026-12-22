import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-claim-alert',
  template: `
    @if (text()) {
      <aside class="claim-alert" role="status">
        <span class="claim-alert-mark" aria-hidden="true">!</span>
        <p>{{ text() }}</p>
      </aside>
    }
  `,
  styles: `
    :host { display: block; }
    .claim-alert {
      align-items: flex-start;
      background: #fff6d9;
      border: 1px solid #c9a23c;
      border-left: 4px solid var(--gold);
      border-radius: var(--radius-sm);
      box-shadow: var(--shadow-card);
      color: #5c4a12;
      display: flex;
      font-size: 0.85rem;
      gap: 10px;
      line-height: 1.55;
      margin: 16px 0;
      padding: 11px 14px;
    }
    .claim-alert p { margin: 0; overflow-wrap: anywhere; white-space: pre-line; }
    .claim-alert-mark {
      align-items: center;
      background: var(--gold);
      border-radius: 50%;
      color: #fff;
      display: inline-flex;
      flex: 0 0 20px;
      font-size: 0.74rem;
      font-weight: 700;
      height: 20px;
      justify-content: center;
      margin-top: 1px;
      width: 20px;
    }
  `,
})
export class ClaimAlert {
  readonly message = input('');
  protected readonly text = computed(() => this.message().trim());
}
