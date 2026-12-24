"""Run at repo root with Python 3.14, open_spiel==2.0.2, numpy==2.5.5 and npm ci."""

import json
import shlex
import subprocess

import pyspiel as p

# hand: (showdown rank, relative weight)
polar = (
    "Ks Kh 7d 7c 2s",
    {"QdQc": (2, 1)},
    {"KdKc": (3, 1), "5h4h": (1, 1), "5s4s": (1, 1)},
)
mixed = (
    "Ks 9h 8d 7c 2s",
    {"JcTc": (4, 1), "AhAd": (2, 1), "9d9c": (3, 1), "AsQs": (1, 0.5)},
    {"JhTh": (4, 1), "AhAc": (2, 0.5), "8s8c": (2.5, 1), "AdQd": (1, 1)},
)


def compare(spot, bets, stack, raise_to=None):
    board, o, i = spot
    deals = [
        (a, b, x * y)
        for a, (u, x) in o.items()
        for b, (v, y) in i.items()
        if not {a[:2], a[2:]} & {b[:2], b[2:]}
    ]
    total = sum(w for a, b, w in deals)
    efg = [
        'EFG 2 R "River" { "OOP" "IP" } ""',
        'c "" 1 "" { '
        + " ".join(f'"d{k}" {w / total:.17f}' for k, (_, _, w) in enumerate(deals))
        + " } 0",
    ]
    # Separate information sets by player, public history and own cards only.
    info = [{}, {}]
    names = {}
    outcomes = []

    # Zero-sum payoffs subtract half of the 10bb starting pot.
    def end(x):
        outcomes.append(x)
        efg.append(f't "" {len(outcomes)} "" {{ {x} {-x} }}')

    def visit(path, who, facing=0, paid=0):
        actions = ["fold", "call"] if facing else ["check"]
        if not facing:
            amounts = bets
        elif raise_to and facing < raise_to:
            amounts = [raise_to]
        else:
            amounts = []
        for v in amounts:
            actions.append(
                ("allin" if v == stack else "raise" if facing else "bet") + f" {v}bb"
            )
        key = (path, (a, b)[who])
        n = info[who].setdefault(key, len(info[who]) + 1)
        names[path] = actions
        efg.append(
            f'p "" {who + 1} {n} "i{who}_{n}" {{ '
            + " ".join(f'"{s}"' for s in actions)
            + " } 0"
        )
        for act in actions:
            if act == "fold":
                end((1 if who else -1) * (5 + paid))
            elif act == "call":
                end(sign * (5 + facing))
            elif act == "check" and who:
                end(sign * 5)
            else:
                visit(
                    path + "/" + act,
                    1 - who,
                    0 if act == "check" else int(act.split()[1][:-2]),
                    facing,
                )

    for a, b, w in deals:
        sign = (o[a][0] > i[b][0]) - (o[a][0] < i[b][0])
        visit("root", 0)
    g = p.load_efg_game("\n".join(efg) + "\n")
    solver = p.CFRPlusSolver(g)
    for t in range(1, 10001):
        solver.evaluate_and_update_policy()
        if t % 25 == 0 and p.exploitability(g, solver.average_policy()) * 10 <= 0.01:
            break

    def rng(r):
        return ",".join(f"{a}:{w}" for a, (_, w) in r.items())

    cmd = [
        "node",
        "--import",
        "tsx",
        "scripts/solve-river.ts",
        "--board",
        board,
        "--oop",
        rng(o),
        "--ip",
        rng(i),
        "--pot",
        "10",
        "--stack",
        str(stack),
        "--bets",
        ",".join(str(v * 10) for v in bets),
        "--max-raises",
        str(int(bool(raise_to))),
        "--target",
        "0.01",
        "--iterations",
        "10000",
        "--json",
    ]
    print(shlex.join(cmd), "# deals", len(deals))
    local = json.loads(subprocess.check_output(cmd))
    print(
        "local",
        local["iterations"],
        local["ev"],
        local["exploitabilityPercent"],
        "external iterations",
        t,
    )
    nodes = {n["id"]: n for n in local["nodes"]}
    assert set(nodes) == set(names)
    for path, actions in names.items():
        assert actions == nodes[path]["actions"]
    assert local["converged"] and local["algorithm"] == "cfr+"
    assert p.exploitability(g, solver.average_policy()) * 10 <= 0.01
    tab = {}

    def walk(s, path, hands, reach, pol, agg):
        if s.is_terminal():
            return
        h = hands[s.current_player()]
        actions = s.legal_actions()
        if pol is None:
            probs = next(
                x["frequencies"] for x in nodes[path]["hands"] if x["combo"] == h
            )
            tab[s.information_state_string()] = list(zip(actions, probs))
        else:
            probs = [pol.action_probabilities(s)[k] for k in actions]
        for j, k in enumerate(actions):
            assert s.action_to_string(k) == names[path][j], (
                s.action_to_string(k),
                names[path][j],
            )
            wt = reach * probs[j]
            agg[path][j] += wt
            walk(s.child(k), path + "/" + names[path][j], hands, wt, pol, agg)

    errors = []
    # First replay the CLI strategy, then evaluate OpenSpiel’s independent solution.
    for pol in [None, solver.average_policy()]:
        agg = {k: [0.0] * len(v) for k, v in names.items()}
        root = g.new_initial_state()
        for k, (a, b, w) in enumerate(deals):
            walk(root.child(k), "root", (a, b), w / total, pol, agg)
        policy = pol or p.TabularPolicy(tab)
        ev = p.expected_returns(root, policy, -1, True)[0] + 5
        ep = p.exploitability(g, policy) * 10
        print("external" if pol else "re-evaluated", ev, ep)
        if pol:
            assert (
                abs(ev - local["ev"]["OOP"]) < 1e-8
                and abs(10 - ev - local["ev"]["IP"]) < 1e-8
                and abs(ep - local["exploitabilityPercent"]) < 1e-8
            )
        if not pol:
            assert (
                abs(ev - local["ev"]["OOP"]) < 1e-8
                and abs(ep - local["exploitabilityPercent"]) < 1e-8
            )
        for path, v in agg.items():
            freq = [x / sum(v) for x in v]
            errors.extend(
                abs(x - y) * 100
                for x, y in zip(freq, nodes[path]["frequencies"], strict=True)
            )
            print(path, round(100 * sum(v), 3), [round(x * 100, 4) for x in freq])
    print("max freq error pp", max(errors))
    assert max(errors) < 1e-6


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions must be enabled")
    compare(polar, [10], 10)
    compare(mixed, [5, 10], 10)
    compare(mixed, [5], 25, 25)
