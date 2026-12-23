use super::*;
use soroban_sdk::testutils::MuxedAddress as _;

/// A small repeatable random number generator.
struct Rng(u64);

impl Rng {
    fn below(&mut self, n: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % n
    }
}

/// Runs random valid and invalid calls, checking after each one that every record is backed.
#[test]
fn books_match_the_records_after_any_sequence() {
    let mut refunds = 0;
    let mut credits = 0;
    for seed in 1..=4 {
        let s = Setup::new();
        let c = s.client();
        let mut rng = Rng(0x9e37_79b9_7f4a_7c15u64.wrapping_mul(seed));
        let mut clock = 0;
        let mut minted = 0;
        let mut ids = std::vec![];
        c.register_custodian(&s.sender, &s.operator);
        for n in 0..3 {
            c.create_invoice(&(INVOICE + n), &s.token, &(300 + 200 * n as i128));
        }
        // Three invoices can split a deposit at most three times beyond the ids called directly.
        for n in 1..=5 {
            let mut id = s.deposit(n);
            for _ in 0..6 {
                ids.push(id.clone());
                id = c.excess_id(&id);
            }
        }
        for _ in 0..150 {
            let d = ids[(rng.below(5) * 6 + rng.below(3)) as usize].clone();
            let tx = s.tx(1);
            let amount = 1 + rng.below(1_200) as i128;
            let customer = [1, 2, INVOICE, INVOICE + 1, INVOICE + 2][rng.below(5) as usize];
            let needs_id = rng.below(3) == 0;
            let (from, t) = (&s.sender, &s.token);
            match rng.below(14) {
                0 => {
                    s.fund(&s.id, amount);
                    minted += amount;
                }
                1 => {
                    s.fund(&s.intake, amount);
                    minted += amount;
                }
                2 => drop(c.try_receipt(&d, &customer, t, &amount, from, &tx, &needs_id)),
                3 => drop(c.try_collect(&d, &customer, t, &amount, from, &tx, &needs_id)),
                4 => drop(c.try_park(
                    &d,
                    t,
                    &amount,
                    from,
                    &tx,
                    &Reason::UnknownId,
                    &Some(customer),
                    &needs_id,
                )),
                5 => drop(c.try_sweep(&d)),
                6 => drop(c.try_claim(&d)),
                7 => drop(c.try_vouch(&d, MuxedAddress::new(from.clone(), customer))),
                8 => drop(c.try_challenge(&d)),
                9 => drop(c.try_approve(&d)),
                10 => drop(c.try_settle(&d)),
                11 => drop(c.try_expire(&d)),
                12 => {
                    let _ = c.try_request_credit(&d, &customer);
                    let _ = c.try_accept_credit(&d, &customer);
                }
                _ => {
                    clock += rng.below(WINDOW * 2);
                    s.at(clock);
                }
            }
            let p = s.books();
            let mut held = 0;
            let mut paid = 0;
            s.env.as_contract(&s.id, || {
                for id in &ids {
                    if let Some(r) = store::receipt(&s.env, id) {
                        held += if r.swept_at.is_none() { r.amount } else { 0 };
                        paid += if r.customer >= INVOICE { r.amount } else { 0 };
                    }
                    if let Some(u) = store::unclaimed(&s.env, id) {
                        if !matches!(u.state, State::Refunded | State::Credited) {
                            held += u.amount;
                        }
                    }
                }
            });
            assert_eq!(p.held, held);
            assert_eq!(s.balance(&s.treasury), p.swept);
            assert_eq!(s.balance(&s.sender), p.refunded);
            assert_eq!(
                p.balance + s.balance(&s.intake) + p.swept + p.refunded,
                minted
            );
            let invoices = (0..3).map(|n| c.get_invoice(&(INVOICE + n)).unwrap());
            assert_eq!(invoices.map(|i| i.paid).sum::<i128>(), paid);
        }
        refunds += s.books().refunded;
        credits += s.books().credited;
    }
    assert!(refunds > 0 && credits > 0);
}
