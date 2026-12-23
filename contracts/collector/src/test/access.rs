use super::*;
use soroban_sdk::{
    testutils::{MockAuth, MockAuthInvoke, MuxedAddress as _},
    xdr::ScErrorType,
    IntoVal, Symbol, Val,
};

type Outcome =
    Result<Result<Val, soroban_sdk::ConversionError>, Result<soroban_sdk::Error, InvokeError>>;

/// Calls a function with only `who` signing, for exactly these arguments.
fn call_as(s: &Setup, who: &Address, name: &'static str, args: &Vec<Val>) -> Outcome {
    let moves_money = name.starts_with("collect");
    let amount: i128 = 10;
    let transfer = [MockAuthInvoke {
        contract: &s.token,
        fn_name: "transfer",
        args: (s.intake.clone(), s.id.clone(), amount).into_val(&s.env),
        sub_invokes: &[],
    }];
    s.env.mock_auths(&[MockAuth {
        address: who,
        invoke: &MockAuthInvoke {
            contract: &s.id,
            fn_name: name,
            args: args.clone(),
            sub_invokes: if moves_money { &transfer } else { &[] },
        },
    }]);
    s.env
        .try_invoke_contract(&s.id, &Symbol::new(&s.env, name), args.clone())
}

#[test]
fn every_function_refuses_every_wrong_signer() {
    let s = Setup::new();
    let c = s.client();
    let e = &s.env;
    let [voucher, replaced, stranger] = core::array::from_fn(|_| Address::generate(e));
    c.register_custodian(&s.sender, &replaced);
    c.register_custodian(&s.sender, &voucher);
    s.fund(&s.id, 1_000);
    s.fund(&s.intake, 1_000);
    s.receipt(1, 1, 10);
    let (plain, vouched, challenged, approved, asked) = (
        s.park(2, 10),
        s.park_from(3, 10, &s.sender, true),
        s.park(4, 10),
        s.park(5, 10),
        s.park(6, 10),
    );
    c.claim(&challenged);
    c.request_credit(&asked, &7);
    c.create_invoice(&INVOICE, &s.token, &10);

    let record = |n: u8| -> Vec<Val> {
        let to = (s.token.clone(), 10i128, s.sender.clone(), s.tx(n));
        (s.deposit(n), 1u64, to.0, to.1, to.2, to.3, false).into_val(e)
    };
    let park = |n: u8| -> Vec<Val> {
        (
            s.deposit(n),
            s.token.clone(),
            10i128,
            s.sender.clone(),
            s.tx(n),
            Reason::NoId,
            None::<u64>,
            false,
        )
            .into_val(e)
    };
    let one = |d: &BytesN<32>| -> Vec<Val> { (d.clone(),).into_val(e) };
    let to = MuxedAddress::new(s.sender.clone(), 77);
    let cases: [(&'static str, Vec<Val>, &Address); 16] = [
        ("receipt", record(10), &s.operator),
        ("collect", record(11), &s.intake),
        ("park", park(12), &s.operator),
        ("collect_unclaimed", park(13), &s.intake),
        ("sweep", one(&s.deposit(1)), &s.operator),
        ("claim", one(&plain), &s.sender),
        ("vouch", (vouched, to).into_val(e), &voucher),
        ("challenge", one(&challenged), &s.admin),
        ("approve", one(&approved), &s.admin),
        ("request_credit", (approved, 7u64).into_val(e), &s.sender),
        ("accept_credit", (asked, 7u64).into_val(e), &s.operator),
        (
            "register_custodian",
            (s.sender.clone(), stranger.clone()).into_val(e),
            &s.sender,
        ),
        (
            "create_invoice",
            (INVOICE + 1, s.token.clone(), 10i128).into_val(e),
            &s.operator,
        ),
        ("cancel_invoice", (INVOICE,).into_val(e), &s.operator),
        ("set_paused", (false,).into_val(e), &s.admin),
        ("set_operator", (stranger.clone(),).into_val(e), &s.admin),
    ];
    let everyone = [
        &s.admin,
        &s.operator,
        &s.intake,
        &s.treasury,
        &s.sender,
        &voucher,
        &replaced,
        &stranger,
    ];
    for (name, args, right) in &cases {
        let before = s.books();
        for who in everyone.iter().filter(|who| *who != right) {
            let error = call_as(&s, who, name, args).unwrap_err();
            // Refused for the missing signature, not by one of the contract's own rules.
            if let Ok(error) = error {
                assert!(!error.is_type(ScErrorType::Contract), "{name}: {error:?}");
            }
        }
        assert_eq!(s.books(), before, "{name}");
        assert!(call_as(&s, right, name, args).is_ok(), "{name}");
    }
}

#[test]
fn a_replaced_operator_or_voucher_loses_its_power() {
    let s = Setup::new();
    let c = s.client();
    let [old, new, operator] = core::array::from_fn(|_| Address::generate(&s.env));
    let d = s.park_from(1, 10, &s.sender, true);
    s.receipt(2, 1, 10);
    c.register_custodian(&s.sender, &old);
    c.register_custodian(&s.sender, &new);
    assert_eq!(c.get_custodian(&s.sender), Some(new.clone()));
    c.set_operator(&operator);
    let vouch = (d, MuxedAddress::new(s.sender.clone(), 77)).into_val(&s.env);
    assert!(call_as(&s, &old, "vouch", &vouch).is_err());
    assert!(call_as(&s, &new, "vouch", &vouch).is_ok());
    let sweep = (s.deposit(2),).into_val(&s.env);
    assert!(call_as(&s, &s.operator, "sweep", &sweep).is_err());
    assert!(call_as(&s, &operator, "sweep", &sweep).is_ok());
}

#[test]
fn anyone_can_settle_and_expire() {
    let s = Setup::new();
    let c = s.client();
    let (claimed, silent) = (s.park(1, 10), s.park(2, 10));
    c.claim(&claimed);
    s.at(EXPIRY);
    s.env.set_auths(&[]);
    c.settle(&claimed);
    c.expire(&silent);
    assert_eq!(s.balance(&s.sender), 20);
}

#[test]
fn a_signature_covers_only_the_arguments_signed() {
    let s = Setup::new();
    let c = s.client();
    c.register_custodian(&s.sender, &s.treasury);
    let d = s.park_from(1, 10, &s.sender, true);
    let to = |id| MuxedAddress::new(s.sender.clone(), id);
    s.env.mock_auths(&[MockAuth {
        address: &s.treasury,
        invoke: &MockAuthInvoke {
            contract: &s.id,
            fn_name: "vouch",
            args: (d.clone(), to(1)).into_val(&s.env),
            sub_invokes: &[],
        },
    }]);
    assert!(c.try_vouch(&d, to(2)).is_err());
    assert!(c.try_vouch(&d, to(1)).is_ok());
}

#[test]
fn pausing_stops_everything_but_the_admin_controls() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 100);
    s.fund(&s.intake, 100);
    s.receipt(1, 1, 10);
    let (parked, claimed) = (s.park(2, 10), s.park(3, 10));
    c.claim(&claimed);
    c.request_credit(&parked, &7);
    c.create_invoice(&INVOICE, &s.token, &10);
    c.set_paused(&true);
    assert!(c.paused());
    s.at(EXPIRY);
    let (d, tx, from, t) = (s.deposit(9), s.tx(9), &s.sender, &s.token);
    let why = Reason::NoId;
    let p = Error::Paused;
    refused(c.try_receipt(&d, &1, t, &5, from, &tx, &false), p);
    refused(c.try_collect(&d, &1, t, &5, from, &tx, &false), p);
    refused(c.try_park(&d, t, &5, from, &tx, &why, &None, &false), p);
    refused(
        c.try_collect_unclaimed(&d, t, &5, from, &tx, &why, &None, &false),
        p,
    );
    refused(c.try_sweep(&s.deposit(1)), p);
    refused(c.try_claim(&parked), p);
    refused(c.try_request_credit(&parked, &7), p);
    refused(c.try_accept_credit(&parked, &7), p);
    refused(c.try_register_custodian(from, from), p);
    refused(c.try_vouch(&parked, MuxedAddress::new(from.clone(), 1)), p);
    refused(c.try_settle(&claimed), p);
    refused(c.try_expire(&parked), p);
    refused(c.try_create_invoice(&(INVOICE + 1), t, &5), p);
    refused(c.try_cancel_invoice(&INVOICE), p);
    s.at(1);
    c.challenge(&claimed);
    c.approve(&claimed);
    c.set_operator(&s.admin);
    c.set_paused(&false);
    c.settle(&claimed);
    c.sweep(&s.deposit(1));
    assert_eq!(s.balance(&s.sender), 10);
}
