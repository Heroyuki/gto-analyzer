# SOLVE-001 リバーCFR+とOpenSpielの比較

2026-12-24、[タスク13](https://app.notion.com/p/43def81b7d5a81d88f3cfb30bfad3668)。自作CLI（main `c06dc2c`）と[OpenSpiel](https://github.com/google-deepmind/open_spiel)のCFRPlusSolverを独立に実行。3条件でEV・被搾取性・全16決定ノードのレンジ集計頻度が下記の許容差内で一致した。

## 再実行

リポジトリ直下で実行する。検証時はmacOS arm64、Node.js 22.23.4、Python 3.14.7。Python依存はこの手動比較専用。対応する配布バイナリのある環境を使う。

```bash
npm ci
python3.14 -m venv .venv-openspiel
.venv-openspiel/bin/python -m pip install --only-binary=:all: --no-deps open_spiel==2.0.2 numpy==2.5.5
.venv-openspiel/bin/python docs/learning/openspiel/compare.py
```

[比較コード](compare.py)は不一致・目標未達なら異常終了する。数値は丸める前に比較する。[実行ログ](results.txt)には各条件のCLI引数と配札数、両者のEV、反復数、再評価結果、各ノードの到達率とアクション頻度（%）を保存した。頻度の順番はチェック→ベット額の昇順、ベットに対してはフォールド→コール→レイズ。

## 条件と実測値

2人、リバー、レーキなし、チップEV、開始ポット10bb。目標は0.01% pot、25反復ごとに判定、上限10,000反復。各行で両実装が同じ反復数で停止。EVと被搾取性は両実装で表示桁まで一致した。

| 条件 | スタック | ベットとレイズ | 決定ノード | 反復 | OOP EV (bb) | IP EV (bb) | 被搾取性 (% pot) |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| A | 10 | 10bbのみ | 4 | 625 | 4.999968 | 5.000032 | 0.002516 |
| B | 10 | 5・10bb、レイズなし | 6 | 275 | 5.658483 | 4.341517 | 0.009738 |
| C | 25 | 5bb、25bbへのレイズ1回まで | 6 | 425 | 5.659138 | 4.340862 | 0.009465 |

- A は `Ks Kh 7d 7c 2s`。OOP `QdQc`、IP `KdKc,5h4h,5s4s`。配札3通り。
- B・C は `Ks 9h 8d 7c 2s`。OOP `JcTc,AhAd,9d9c,AsQs:0.5`、IP `JhTh,AhAc:0.5,8s8c,AdQd`。重複除外後14通り。指定のない重みは1。

## 比較方法と限界

1. OpenSpiel側は上記の配札を重みの積で正規化し、手札と公開履歴ごとに情報集合を構築。勝敗はボードごとに手で定義した。B・CはJT、99、88、AA、AQの順に強い。
2. OpenSpielのゼロ和EVに5bbを戻し、CLIの取り分と比較。被搾取性は両者の最適反応による改善量の平均を10bbで割って百分率に換算。許容差はEVが1e-8 bb未満、被搾取性が1e-8 % pot未満。
3. 自作の平均戦略をOpenSpielに読み込んだ結果（re-evaluated）と独立に解いた結果（external）をそれぞれ自作値（local）と照合。全配札を到達確率で重み付けした各アクションの頻度差は最大約3.0e-13ポイント（許容差1e-6ポイント未満）。

固定した小規模な3条件に限る。コンボ別の戦略一致、汎用の役判定、フルレンジ、市販ソルバー、速度・メモリー使用量はこの比較では検証していない。均衡が複数ある場合、一般に頻度の一致は保証されない。
