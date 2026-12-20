/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/token_derby.json`.
 */
export type TokenDerby = {
  "address": "AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9",
  "metadata": {
    "name": "tokenDerby",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Token Derby: tokens race on live prices, settled via MagicBlock Ephemeral Rollups"
  },
  "instructions": [
    {
      "name": "abortRace",
      "docs": [
        "Timeout exit on the ER: a race that never started or never finished is cancelled",
        "(full refunds) and returned to Solana."
      ],
      "discriminator": [
        80,
        118,
        133,
        70,
        103,
        210,
        108,
        115
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        },
        {
          "name": "magicContext",
          "writable": true,
          "address": "MagicContext1111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "cancelRace",
      "docs": [
        "Timeout exit on base for a race that was never delegated. The admin may cancel any time."
      ],
      "discriminator": [
        223,
        214,
        232,
        232,
        43,
        15,
        165,
        234
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "claim",
      "docs": [
        "Pays a winning or refundable ticket and closes it (rent returns to the player).",
        "Losing tickets can also be closed this way to recover their rent."
      ],
      "discriminator": [
        62,
        198,
        214,
        193,
        213,
        159,
        108,
        210
      ],
      "accounts": [
        {
          "name": "player",
          "writable": true,
          "signer": true,
          "relations": [
            "ticket"
          ]
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          },
          "relations": [
            "ticket"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ]
          }
        },
        {
          "name": "ticket",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "closeRace",
      "docs": [
        "Reclaims a settled race once every ticket is claimed. The race rent returns to the",
        "admin; whatever is left in the vault (the fee, rounding dust) goes to the treasury."
      ],
      "discriminator": [
        43,
        141,
        231,
        200,
        195,
        209,
        100,
        140
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "treasury",
          "writable": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "createRace",
      "docs": [
        "Opens a new race on a track. Anyone (normally the keeper) may call it.",
        "Race ids stay global so every race PDA, vault and ticket keeps its existing seeds."
      ],
      "discriminator": [
        233,
        107,
        148,
        159,
        241,
        155,
        226,
        54
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "track",
          "writable": true
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "config.nextRaceId",
                "account": "config"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "delegateRace",
      "docs": [
        "Hands the race account to the Ephemeral Rollup once betting has closed.",
        "Optional `remaining_accounts[0]` pins the ER validator identity."
      ],
      "discriminator": [
        143,
        209,
        21,
        239,
        142,
        60,
        93,
        209
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "bufferRace",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                137,
                121,
                183,
                141,
                100,
                60,
                7,
                8,
                247,
                132,
                43,
                169,
                173,
                251,
                9,
                230,
                76,
                137,
                21,
                23,
                156,
                220,
                237,
                139,
                203,
                99,
                74,
                133,
                218,
                102,
                111,
                108
              ]
            }
          }
        },
        {
          "name": "delegationRecordRace",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "delegationMetadataRace",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110,
                  45,
                  109,
                  101,
                  116,
                  97,
                  100,
                  97,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "raceId"
              }
            ]
          }
        },
        {
          "name": "ownerProgram",
          "address": "AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9"
        },
        {
          "name": "delegationProgram",
          "address": "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "raceId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "finishRace",
      "docs": [
        "Photo finish: final read, pick the winner(s), settle the race account back to Solana."
      ],
      "discriminator": [
        174,
        118,
        135,
        231,
        103,
        31,
        171,
        94
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        },
        {
          "name": "magicContext",
          "writable": true,
          "address": "MagicContext1111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initConfig",
      "discriminator": [
        23,
        235,
        115,
        232,
        168,
        96,
        1,
        231
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "configParams"
            }
          }
        }
      ]
    },
    {
      "name": "initTrack",
      "docs": [
        "Creates a basket of runners. Races on it copy its runners at creation."
      ],
      "discriminator": [
        72,
        92,
        101,
        10,
        4,
        134,
        161,
        211
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "track",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "trackId",
          "type": "u8"
        },
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "trackParams"
            }
          }
        }
      ]
    },
    {
      "name": "placeBet",
      "discriminator": [
        222,
        62,
        67,
        220,
        63,
        166,
        126,
        33
      ],
      "accounts": [
        {
          "name": "player",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ]
          }
        },
        {
          "name": "ticket",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "horse",
          "type": "u8"
        },
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "processUndelegation",
      "discriminator": [
        196,
        28,
        41,
        206,
        48,
        37,
        51,
        167
      ],
      "accounts": [
        {
          "name": "baseAccount",
          "writable": true
        },
        {
          "name": "buffer",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  110,
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  101,
                  45,
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "baseAccount"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                181,
                183,
                0,
                225,
                242,
                87,
                58,
                192,
                204,
                6,
                34,
                1,
                52,
                74,
                207,
                151,
                184,
                53,
                6,
                235,
                140,
                229,
                25,
                152,
                204,
                98,
                126,
                24,
                147,
                128,
                167,
                62
              ]
            }
          }
        },
        {
          "name": "payer",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountSeeds",
          "type": {
            "vec": "bytes"
          }
        }
      ]
    },
    {
      "name": "startRace",
      "docs": [
        "Gates open: records every horse's starting price. `remaining_accounts` = 6 feeds in order."
      ],
      "discriminator": [
        167,
        209,
        181,
        53,
        90,
        108,
        220,
        120
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "sweepFee",
      "discriminator": [
        13,
        53,
        93,
        89,
        43,
        177,
        127,
        31
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "treasury",
          "writable": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "race"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "tick",
      "docs": [
        "Records current positions. Permissionless and harmless: it only snapshots oracle prices."
      ],
      "discriminator": [
        92,
        79,
        44,
        8,
        101,
        80,
        63,
        15
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "race",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  97,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "race.raceId",
                "account": "race"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "updateConfig",
      "discriminator": [
        29,
        158,
        252,
        191,
        10,
        83,
        219,
        99
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "configParams"
            }
          }
        }
      ]
    },
    {
      "name": "updateTrack",
      "discriminator": [
        160,
        165,
        244,
        33,
        85,
        207,
        181,
        12
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "track",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "trackParams"
            }
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "race",
      "discriminator": [
        114,
        93,
        186,
        119,
        99,
        123,
        162,
        192
      ]
    },
    {
      "name": "ticket",
      "discriminator": [
        41,
        228,
        24,
        165,
        78,
        90,
        235,
        200
      ]
    },
    {
      "name": "track",
      "discriminator": [
        148,
        45,
        9,
        235,
        14,
        15,
        36,
        159
      ]
    },
    {
      "name": "vault",
      "discriminator": [
        211,
        8,
        232,
        43,
        2,
        152,
        117,
        119
      ]
    }
  ],
  "events": [
    {
      "name": "betPlaced",
      "discriminator": [
        88,
        88,
        145,
        226,
        126,
        206,
        32,
        0
      ]
    },
    {
      "name": "claimed",
      "discriminator": [
        217,
        192,
        123,
        72,
        108,
        150,
        248,
        33
      ]
    },
    {
      "name": "raceFinished",
      "discriminator": [
        39,
        45,
        229,
        137,
        128,
        191,
        40,
        31
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Signer is not the config admin"
    },
    {
      "code": 6001,
      "name": "invalidConfig",
      "msg": "Invalid config value"
    },
    {
      "code": 6002,
      "name": "badHorse",
      "msg": "Horse index out of range"
    },
    {
      "code": 6003,
      "name": "betTooSmall",
      "msg": "Bet is below the minimum"
    },
    {
      "code": 6004,
      "name": "bettingClosed",
      "msg": "Betting is closed for this race"
    },
    {
      "code": 6005,
      "name": "bettingOpen",
      "msg": "Betting is still open"
    },
    {
      "code": 6006,
      "name": "wrongStatus",
      "msg": "Race is not in the required state"
    },
    {
      "code": 6007,
      "name": "raceNotOver",
      "msg": "Race has not reached its end time"
    },
    {
      "code": 6008,
      "name": "raceOver",
      "msg": "Race is already over; call finish_race"
    },
    {
      "code": 6009,
      "name": "tooEarlyToAbort",
      "msg": "Too early to abort this race"
    },
    {
      "code": 6010,
      "name": "wrongFeed",
      "msg": "Price feed account does not match the race configuration"
    },
    {
      "code": 6011,
      "name": "wrongFeedOwner",
      "msg": "Price feed is not owned by the MagicBlock oracle"
    },
    {
      "code": 6012,
      "name": "badFeedData",
      "msg": "Price feed account could not be decoded"
    },
    {
      "code": 6013,
      "name": "feedNotInitialized",
      "msg": "Price feed has never been published"
    },
    {
      "code": 6014,
      "name": "staleFeed",
      "msg": "Price feed is stale"
    },
    {
      "code": 6015,
      "name": "badPrice",
      "msg": "Price must be positive"
    },
    {
      "code": 6016,
      "name": "missingFeeds",
      "msg": "Expected one feed account per horse in remaining accounts"
    },
    {
      "code": 6017,
      "name": "wrongTicket",
      "msg": "Ticket does not belong to this race or player"
    },
    {
      "code": 6018,
      "name": "noFee",
      "msg": "Fee already swept or not applicable"
    },
    {
      "code": 6019,
      "name": "vaultShort",
      "msg": "Vault does not hold enough lamports"
    },
    {
      "code": 6020,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6021,
      "name": "wrongTrack",
      "msg": "Race belongs to another track"
    },
    {
      "code": 6022,
      "name": "trackPaused",
      "msg": "Track is paused"
    },
    {
      "code": 6023,
      "name": "unclaimedTickets",
      "msg": "Race still has unclaimed tickets"
    }
  ],
  "types": [
    {
      "name": "betPlaced",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "raceId",
            "type": "u64"
          },
          {
            "name": "player",
            "type": "pubkey"
          },
          {
            "name": "horse",
            "type": "u8"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "claimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "raceId",
            "type": "u64"
          },
          {
            "name": "player",
            "type": "pubkey"
          },
          {
            "name": "horse",
            "type": "u8"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "feeBps",
            "type": "u16"
          },
          {
            "name": "betSecs",
            "type": "u32"
          },
          {
            "name": "raceSecs",
            "type": "u32"
          },
          {
            "name": "maxAgeS",
            "type": "u32"
          },
          {
            "name": "minBet",
            "type": "u64"
          },
          {
            "name": "nextRaceId",
            "type": "u64"
          },
          {
            "name": "horses",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "horse"
                  }
                },
                6
              ]
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "configParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "feeBps",
            "type": "u16"
          },
          {
            "name": "betSecs",
            "type": "u32"
          },
          {
            "name": "raceSecs",
            "type": "u32"
          },
          {
            "name": "maxAgeS",
            "type": "u32"
          },
          {
            "name": "minBet",
            "type": "u64"
          },
          {
            "name": "horses",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "horse"
                  }
                },
                6
              ]
            }
          }
        ]
      }
    },
    {
      "name": "horse",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feed",
            "docs": [
              "MagicBlock oracle feed PDA (read on the ER only)."
            ],
            "type": "pubkey"
          },
          {
            "name": "symbol",
            "docs": [
              "ASCII symbol, zero padded, e.g. b\"SOL\\0\\0\\0\\0\\0\"."
            ],
            "type": {
              "array": [
                "u8",
                8
              ]
            }
          }
        ]
      }
    },
    {
      "name": "race",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "raceId",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "raceStatus"
              }
            }
          },
          {
            "name": "createdTs",
            "type": "i64"
          },
          {
            "name": "betCloseTs",
            "type": "i64"
          },
          {
            "name": "startTs",
            "type": "i64"
          },
          {
            "name": "endTs",
            "type": "i64"
          },
          {
            "name": "raceSecs",
            "type": "u32"
          },
          {
            "name": "maxAgeS",
            "type": "u32"
          },
          {
            "name": "feeBps",
            "type": "u16"
          },
          {
            "name": "horses",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "horse"
                  }
                },
                6
              ]
            }
          },
          {
            "name": "startPrice",
            "type": {
              "array": [
                "i64",
                6
              ]
            }
          },
          {
            "name": "lastPrice",
            "type": {
              "array": [
                "i64",
                6
              ]
            }
          },
          {
            "name": "changePpm",
            "docs": [
              "Price change since the start in parts per million."
            ],
            "type": {
              "array": [
                "i64",
                6
              ]
            }
          },
          {
            "name": "pools",
            "type": {
              "array": [
                "u64",
                6
              ]
            }
          },
          {
            "name": "totalPool",
            "type": "u64"
          },
          {
            "name": "tickets",
            "type": "u32"
          },
          {
            "name": "winnerMask",
            "docs": [
              "Bit i set => horse i won (ties set several bits)."
            ],
            "type": "u8"
          },
          {
            "name": "tickCount",
            "type": "u32"
          },
          {
            "name": "lastTickTs",
            "type": "i64"
          },
          {
            "name": "feeTaken",
            "type": "bool"
          },
          {
            "name": "paidOut",
            "type": "u64"
          },
          {
            "name": "trackId",
            "docs": [
              "Track this race ran on, and how many of `horses` are real runners."
            ],
            "type": "u8"
          },
          {
            "name": "numHorses",
            "type": "u8"
          },
          {
            "name": "claims",
            "docs": [
              "Tickets claimed (and closed) so far; the race can be closed once this equals `tickets`."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "raceFinished",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "raceId",
            "type": "u64"
          },
          {
            "name": "winnerMask",
            "type": "u8"
          },
          {
            "name": "changePpm",
            "type": {
              "array": [
                "i64",
                6
              ]
            }
          }
        ]
      }
    },
    {
      "name": "raceStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "betting"
          },
          {
            "name": "running"
          },
          {
            "name": "finished"
          },
          {
            "name": "cancelled"
          }
        ]
      }
    },
    {
      "name": "ticket",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "race",
            "type": "pubkey"
          },
          {
            "name": "player",
            "type": "pubkey"
          },
          {
            "name": "horse",
            "type": "u8"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "track",
      "docs": [
        "A basket of runners (crypto majors, memes, stocks...). Each track runs its own races."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "trackId",
            "type": "u8"
          },
          {
            "name": "name",
            "docs": [
              "Display name, zero padded."
            ],
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "numHorses",
            "type": "u8"
          },
          {
            "name": "horses",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "horse"
                  }
                },
                6
              ]
            }
          },
          {
            "name": "lastRaceId",
            "docs": [
              "Latest race opened on this track and the one before it (valid once has_race / race_count > 1)."
            ],
            "type": "u64"
          },
          {
            "name": "prevRaceId",
            "type": "u64"
          },
          {
            "name": "raceCount",
            "type": "u64"
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "trackParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "name",
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "numHorses",
            "type": "u8"
          },
          {
            "name": "horses",
            "docs": [
              "Slots at index >= num_horses are ignored (pass Pubkey::default())."
            ],
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "horse"
                  }
                },
                6
              ]
            }
          },
          {
            "name": "paused",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "vault",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "race",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "configSeed",
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "raceSeed",
      "type": "bytes",
      "value": "[114, 97, 99, 101]"
    },
    {
      "name": "ticketSeed",
      "type": "bytes",
      "value": "[116, 105, 99, 107, 101, 116]"
    },
    {
      "name": "trackSeed",
      "type": "bytes",
      "value": "[116, 114, 97, 99, 107]"
    },
    {
      "name": "vaultSeed",
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    }
  ]
};
