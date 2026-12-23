use super::*;
use soroban_sdk::{
    testutils::{Events as _, MuxedAddress as _},
    xdr::{
        AccountEntry, AccountEntryExt, AccountId, Asset, ContractEventBody, LedgerEntry,
        LedgerEntryData, LedgerEntryExt, LedgerKey, LedgerKeyAccount, LedgerKeyTrustLine,
        PublicKey, ScAddress, ScVal, SequenceNumber, Thresholds, TrustLineAsset, TrustLineEntry,
        TrustLineEntryExt, TrustLineFlags, Uint256,
    },
};
use std::rc::Rc;

fn add_entry(s: &Setup, key: LedgerKey, data: LedgerEntryData) {
    let entry = LedgerEntry {
        data,
        last_modified_ledger_seq: 0,
        ext: LedgerEntryExt::V0,
    };
    s.env
        .host()
        .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
        .unwrap();
}

fn account_id(byte: u8) -> AccountId {
    AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([byte; 32])))
}

/// A classic account (G) with no trustline.
fn account(s: &Setup, byte: u8) -> Address {
    add_entry(
        s,
        LedgerKey::Account(LedgerKeyAccount {
            account_id: account_id(byte),
        }),
        LedgerEntryData::Account(AccountEntry {
            account_id: account_id(byte),
            balance: 100_000_000,
            seq_num: SequenceNumber(0),
            num_sub_entries: 0,
            inflation_dest: None,
            flags: 0,
            home_domain: Default::default(),
            thresholds: Thresholds([1; 4]),
            signers: Default::default(),
            ext: AccountEntryExt::V0,
        }),
    );
    Address::try_from_val(&s.env, &ScAddress::Account(account_id(byte))).unwrap()
}

fn trust(s: &Setup, byte: u8) {
    let Asset::CreditAlphanum4(asset) = s.asset.asset() else {
        panic!("unexpected asset");
    };
    let asset = TrustLineAsset::CreditAlphanum4(asset);
    add_entry(
        s,
        LedgerKey::Trustline(LedgerKeyTrustLine {
            account_id: account_id(byte),
            asset: asset.clone(),
        }),
        LedgerEntryData::Trustline(TrustLineEntry {
            account_id: account_id(byte),
            asset,
            balance: 0,
            limit: i64::MAX,
            flags: TrustLineFlags::AuthorizedFlag as u32,
            ext: TrustLineEntryExt::V0,
        }),
    );
}

/// The recipient and customer id in the token's transfer event from the last call.
fn transfer(s: &Setup) -> (ScVal, Option<u64>) {
    let events = s.env.events().all().filter_by_contract(&s.token);
    let [event] = events.events() else {
        panic!("expected one token event");
    };
    let ContractEventBody::V0(body) = &event.body;
    assert_eq!(
        body.topics[0],
        ScVal::Symbol("transfer".try_into().unwrap())
    );
    let id = match &body.data {
        ScVal::Map(Some(map)) => map.iter().find_map(|e| match (&e.key, &e.val) {
            (ScVal::Symbol(key), ScVal::U64(id)) if key.to_utf8_string_lossy() == "to_muxed_id" => {
                Some(*id)
            }
            _ => None,
        }),
        _ => None,
    };
    (body.topics[2].clone(), id)
}

fn refund_carries_the_id(s: &Setup, sender: Address, prefix: u8, customer: u64) {
    let c = s.client();
    let to = MuxedAddress::new(sender.clone(), customer);
    c.register_custodian(&sender, &Address::generate(&s.env));
    let d = s.park_from(1, 100, &sender, true);
    c.vouch(&d, &to);
    // Read back from storage in a later call, then rebuilt at settlement.
    let stored = s.unclaimed(&d).refund_to.unwrap();
    assert_eq!(stored.to_bytes().get(0), Some(prefix));
    assert_eq!(MuxedAddress::from_string(&stored), to);
    s.at(WINDOW);
    c.settle(&d);
    let expected = (ScVal::from(&sender), Some(customer));
    assert_eq!(transfer(s), expected);
    assert_eq!(s.balance(&sender), 100);
    s.books();
}

#[test]
fn a_refund_to_an_account_carries_the_customer_id() {
    let s = Setup::new();
    let sender = account(&s, 9);
    trust(&s, 9);
    refund_carries_the_id(&s, sender, b'M', 4_242);
}

#[test]
fn a_refund_to_a_contract_carries_the_customer_id() {
    let s = Setup::new();
    let sender = s.sender.clone();
    refund_carries_the_id(&s, sender, b'W', u64::MAX);
}

#[test]
fn id_zero_is_an_id() {
    let s = Setup::new();
    let sender = s.sender.clone();
    refund_carries_the_id(&s, sender, b'W', 0);
}

#[test]
fn a_plain_refund_carries_no_id() {
    let s = Setup::new();
    let d = s.park(1, 100);
    s.client().claim(&d);
    s.at(WINDOW);
    s.client().settle(&d);
    assert_eq!(transfer(&s), (ScVal::from(&s.sender), None));
}

#[test]
fn a_failed_refund_changes_nothing_and_can_be_retried() {
    let s = Setup::new();
    let c = s.client();
    let sender = account(&s, 9);
    let (claimed, waiting) = (
        s.park_from(1, 100, &sender, false),
        s.park_from(2, 30, &sender, false),
    );
    c.claim(&claimed);
    s.at(EXPIRY);
    let before = (s.unclaimed(&claimed), s.unclaimed(&waiting), s.books());
    // The sender has no trustline, so the token refuses the transfer.
    assert!(c.try_settle(&claimed).is_err());
    assert!(c.try_expire(&claimed).is_err());
    assert!(c.try_expire(&waiting).is_err());
    assert_eq!(
        (s.unclaimed(&claimed), s.unclaimed(&waiting), s.books()),
        before
    );
    trust(&s, 9);
    c.settle(&claimed);
    c.expire(&waiting);
    assert_eq!((s.balance(&sender), s.books().held), (130, 0));
}
