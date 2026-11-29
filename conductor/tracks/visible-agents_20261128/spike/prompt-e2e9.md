Automated end-to-end test. In ONE message start 2 helpers at once (Agent tool, general-purpose, model haiku):
- Helper A: "In ONE message start 2 helpers of your own at once (Agent tool, general-purpose, model haiku): one answering 'what is 6 times 7' and one answering 'what is 9 times 9'. When BOTH answers have arrived, reply with both numbers."
- Helper B: "Start a background shell job (run_in_background) that runs: Start-Sleep -Seconds 40. When it has finished, reply with the word FINISHED."
Never start any helper a second time. When both helpers have answered, reply with exactly what each said and how it reached you.
