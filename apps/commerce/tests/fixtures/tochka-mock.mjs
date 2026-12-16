// Isolated fixture: never register as a Medusa runtime provider. No network or secrets.
export class TochkaMock {
  #payments = new Map();
  #refunds = new Map();
  #sequence = 0;
  create({ key, orderId, amountMinor, currency, method }) {
    if (!key || !orderId || !Number.isSafeInteger(amountMinor) || amountMinor <= 0 ||
        currency !== 'RUB' || !['card','sbp'].includes(method)) throw Error('invalid payment');
    const request = JSON.stringify([orderId, amountMinor, currency, method]);
    const prior = this.#payments.get(key);
    if (prior) {
      if (prior.request !== request) throw Error('idempotency conflict');
      return this.status(prior.operationId);
    }
    const operationId = 'mock-' + (++this.#sequence);
    this.#payments.set(key, {request, operationId, orderId, amountMinor, currency, method,
      url: 'https://payment.example.invalid/' + operationId, status: 'pending', refundedMinor: 0});
    return this.status(operationId);
  }
  #find(id) {
    const p = [...this.#payments.values()].find(x => x.operationId === id);
    if (!p) throw Error('unknown operation');
    return p;
  }
  status(id) {
    const {request, ...safe} = this.#find(id);
    return {...safe};
  }
  // Test-only canonical bank state transition; never called from a redirect/webhook.
  settleForTest(id) { this.#find(id).status = 'captured'; return this.status(id); }
  refund({key, operationId, amountMinor}) {
    if (!key || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw Error('invalid refund');
    const request = JSON.stringify([operationId, amountMinor]);
    const prior = this.#refunds.get(key);
    if (prior) {
      if (prior.request !== request) throw Error('idempotency conflict');
      return {...prior.result};
    }
    const p = this.#find(operationId);
    if (p.status !== 'captured' || amountMinor > p.amountMinor - p.refundedMinor) throw Error('refund refused');
    p.refundedMinor += amountMinor;
    const result = {refundId:'mock-refund-' + (++this.#sequence), operationId, amountMinor, status:'refunded'};
    this.#refunds.set(key,{request,result});
    return {...result};
  }
}
