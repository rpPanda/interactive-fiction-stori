// Romance fixtures. ROMANCE_SHORT is the plan the live romance@2 planner made for the short-wry golden case (a
// Pride and Prejudice world, 10 December 2026), checked by hand and completed with romance@3's required hero and turn fields.
// ROMANCE_MEDIUM is the older hand-written
// medium plan, still in version 1's counts: it is deferred until a version 2 medium plan is generated, and the tests
// that read it are skipped until then.
import type { CastingMaterial } from "@/src/story/casting";
import type { StoryPlan } from "@/src/story/plan";
import type { Settings } from "@/src/story/state";
import type { WorldMaterial } from "@/src/story/world";

export const ROMANCE_SETTINGS: Settings = {
  protagonist: { name: "Harriet Long", about: "At twenty-three, the eldest of five at Purvis Lodge, who decides what people mean before they finish speaking." },
  tone: "wry",
  person: "third",
  canon: "keep",
};


const mk = (a: Omit<StoryPlan["actions"][number], "requires" | "present" | "place"> & Partial<Pick<StoryPlan["actions"][number], "place" | "present">>): StoryPlan["actions"][number] => ({
  requires: { reveals: [], flags: [] },
  place: null,
  present: [],
  ...a,
});

const standing = (from: string, toward: string, axis: "trust" | "affection", word: string) => ({ from, toward, axis, word }) as const;

/** The live romance@2 planner's short plan (four chapters, golden case short-wry), before romance@3's required hero and turn fields. */
const ROMANCE_SHORT_BASE: StoryPlan = {
  "genre": {
    "id": "romance",
    "version": 3
  },
  "title": "A Private Understanding",
  "hook": "In Meryton, even a harmless confidence can become the day's entertainment.",
  "question": "Will Harriet Long and Elizabeth Bennet find a way to be together?",
  "stakes": "An attachment may be lost before either woman has found a safe way to speak of it.",
  "blurb": "Harriet Long, the eldest of five at Purvis Lodge, has a habit of deciding what people mean before they finish speaking. In the spring of 1811, a meeting at the Meryton library gives her an unexpectedly agreeable companion in Elizabeth Bennet. As their acquaintance grows, small confidences become harder to distinguish from matters of consequence. Will Harriet and Elizabeth find a way to be together?",
  "telling": {
    "mode": "close",
    "viewpoints": [
      {
        "name": "Harriet Long",
        "about": "At twenty-three, the eldest daughter of Purvis Lodge is quick to judge, sharp in company, and eager to make a life of her own."
      }
    ],
    "person": "third",
    "span": null
  },
  "endings": {
    "hopeful": "Harriet and Elizabeth agree to a private attachment, with time together already arranged and no pretence that discretion is effortless. A cool friendship remains to be mended, but Harriet has someone with whom she can face the work.",
    "bittersweet": "Harriet and Elizabeth part as friends, preserving their regard but not becoming lovers. Harriet returns to Purvis Lodge with a clearer understanding of Elizabeth and of the happiness she has let pass.",
    "dark": "Their attempt at understanding comes too late, and Elizabeth withdraws from the intimacy they might have shared. Harriet resumes her place at Purvis Lodge; their subsequent meetings are polite, and neither mistakes politeness for what has been lost."
  },
  "acts": [
    {
      "number": 1,
      "place": "Miss Pritchard's circulating library, Meryton",
      "time": "Friday, 3 May 1811, eleven in the morning",
      "present": [
        "elizabeth",
        "jane",
        "pritchard",
        "fenwick"
      ],
      "beats": [
        "Harriet meets Jane and Elizabeth while Miss Pritchard searches for a promised volume; Elizabeth makes Harriet laugh at the competing claims of two subscribers.",
        "Jane mentions a call at which she was overlooked. Elizabeth quietly asks Harriet not to repeat it, and Mrs. Fenwick reminds Harriet of an engagement for the following morning.",
        "Miss Pritchard comes back with the promised volume and finds Harriet and the Bennet sisters at the counter, talking low."
      ],
      "throughline": {
        "want": "To find out what Elizabeth means by her company before deciding what to make of it.",
        "personalStake": "Her quick judgement has served her well in Meryton, and a wrong reading of Elizabeth could cost her an acquaintance she has begun to value.",
        "opposition": "Elizabeth's own guardedness, and a shop where any word spoken at the counter can be overheard and carried out the door.",
        "change": "Harriet is trusted with a confidence and must keep it, so she moves from watching Elizabeth at a distance to sharing something with her."
      },
      "turns": [
        {
          "event": "Harriet meets Jane and Elizabeth while Miss Pritchard searches for a promised volume; Elizabeth makes Harriet laugh at the competing claims of two subscribers.",
          "situationChange": "Harriet, who meant only to watch the Bennet sisters from a distance, is drawn into their talk and laughs in front of the shop, so she is now on speaking terms with Elizabeth.",
          "viewpointWant": "To keep her own judgement of the room and not give herself away by laughing too readily.",
          "obstacle": "Elizabeth's quickness, which gets Harriet laughing before she has decided what she thinks of her.",
          "characterSubtext": []
        },
        {
          "event": "Jane mentions a call at which she was overlooked. Elizabeth quietly asks Harriet not to repeat it, and Mrs. Fenwick reminds Harriet of an engagement for the following morning.",
          "situationChange": "Harriet is trusted with a small hurt of Jane's and asked to keep it, so she now holds a confidence she did not seek, and her next morning is already promised to Mrs. Fenwick.",
          "viewpointWant": "To learn what Elizabeth is asking of her, and to answer without taking a side in the Bennets' affairs.",
          "obstacle": "Mrs. Fenwick's reminder cuts the talk short before Harriet can ask why Elizabeth wants it kept.",
          "characterSubtext": [
            {
              "character": "Elizabeth Bennet",
              "wantOrSuspicion": "Wants Jane's disappointment kept from the neighbourhood, and watches to see whether Harriet will agree."
            }
          ]
        },
        {
          "event": "Miss Pritchard comes back with the promised volume and finds Harriet and the Bennet sisters at the counter, talking low.",
          "situationChange": "Miss Pritchard has seen Harriet in a low, earnest talk with the Bennet sisters, so Harriet is now someone the library's keeper will ask about, and she must decide what to say.",
          "viewpointWant": "To leave the shop with Jane's confidence kept and nothing more said than she must.",
          "obstacle": "Miss Pritchard's open curiosity, and a shop so small that anything said at the counter can be heard from the shelves.",
          "characterSubtext": [
            {
              "character": "Miss Anne Pritchard",
              "wantOrSuspicion": "Takes an interest in any talk held at her counter, and may take this one for gossip."
            }
          ]
        }
      ],
      "mustNot": [
        "Explain Elizabeth's private feelings or the full reason she will later hold back.",
        "Present Jane's neglected call as a grave scandal."
      ],
      "hook": "Miss Pritchard asks Harriet what the Bennet sisters were saying so earnestly."
    },
    {
      "number": 2,
      "place": "Miss Pritchard's circulating library, Meryton",
      "time": "Saturday, 4 May 1811, eleven in the morning",
      "present": [
        "elizabeth",
        "jane",
        "pritchard"
      ],
      "beats": [
        "The morning's separate errands bring Harriet and the Bennet sisters back to the library, where a new parcel has arrived.",
        "Miss Pritchard asks Harriet's opinion of the new novels and keeps her at the counter while Elizabeth is at the shelves.",
        "Elizabeth and Harriet find an opportunity for conversation amid Miss Pritchard's business; Jane makes an easy, affectionate companion to them both."
      ],
      "throughline": {
        "want": "To learn whether Elizabeth still wants her company now that they share a confidence.",
        "personalStake": "Her own discretion is now in question, and one careless word from the library would cost her Elizabeth's trust.",
        "opposition": "A busy shop full of other people's errands, and Elizabeth's own care about being seen to seek her out.",
        "change": "Elizabeth's request turns from a confidence to a question about Harriet's own time, so the matter is now Harriet's to answer."
      },
      "turns": [
        {
          "event": "The morning's separate errands bring Harriet and the Bennet sisters back to the library, where a new parcel has arrived.",
          "situationChange": "Harriet is back in the shop where she was asked yesterday to keep Jane's disappointment to herself, and the new parcel keeps the sisters here, so she cannot leave without seeming to avoid them.",
          "viewpointWant": "To finish her own errand and learn whether Elizabeth is as easy with her as she was yesterday.",
          "obstacle": "The shop is busy with the parcel and Jane is at her elbow, so no private word is yet possible.",
          "characterSubtext": []
        },
        {
          "event": "Miss Pritchard asks Harriet's opinion of the new novels and keeps her at the counter while Elizabeth is at the shelves.",
          "situationChange": "Harriet must give a considered opinion of the new novels in front of the shop, and her chance to speak with Elizabeth is put off until Miss Pritchard lets her go.",
          "viewpointWant": "To be civil to Miss Pritchard and still reach Elizabeth before the sisters leave.",
          "obstacle": "Miss Pritchard's questions are friendly, but they keep Harriet in full view of the shop.",
          "characterSubtext": [
            {
              "character": "Miss Anne Pritchard",
              "wantOrSuspicion": "Is still curious about the talk she found at her counter yesterday, and may be keeping Harriet close to hear more."
            }
          ]
        },
        {
          "event": "Elizabeth and Harriet find an opportunity for conversation amid Miss Pritchard's business; Jane makes an easy, affectionate companion to them both.",
          "situationChange": "Harriet and Elizabeth exchange a few private sentences amid the shop's business, and Elizabeth's manner is warmer than her words, so Harriet must decide how much of her own liking to show.",
          "viewpointWant": "To find out what Elizabeth wants of her without saying more than she means.",
          "obstacle": "Miss Pritchard's business and Jane's presence keep the talk to small matters.",
          "characterSubtext": [
            {
              "character": "Elizabeth Bennet",
              "wantOrSuspicion": "Wants a word with Harriet and keeps it light in front of the shop."
            }
          ]
        }
      ],
      "mustNot": [
        "Disclose the full obstacle or Elizabeth's unspoken love.",
        "Assume that Harriet kept the confidence, took the walk, or repeated the story."
      ],
      "hook": "Elizabeth asks whether Harriet will be at home on Monday, and waits for her answer."
    },
    {
      "number": 3,
      "place": "The drawing room at Purvis Lodge",
      "time": "Monday, 6 May 1811, eleven in the morning",
      "present": [
        "elizabeth",
        "jane",
        "fenwick"
      ],
      "beats": [
        "Jane and Elizabeth call at Purvis Lodge; Mrs. Fenwick joins the party, and the conversation turns from books to the neighbourhood's talent for knowing everyone's affairs.",
        "A few minutes of relative privacy leave Harriet and Elizabeth more conscious of each other than the ordinary visit would suggest.",
        "After the visit, Jane brings Harriet a note: Elizabeth asks for a private word at Mrs. Fenwick's the next morning, or on Oakham Mount if Harriet prefers."
      ],
      "throughline": {
        "want": "To learn what the look and the silence meant, without asking about them outright.",
        "personalStake": "Being wrong would cost her an acquaintance she values; being right would commit her to a choice the neighbourhood would watch.",
        "opposition": "Mrs. Fenwick's plain dealing and the visit's company, which leave no room to speak, and a neighbourhood that knows everyone's affairs.",
        "change": "Harriet is asked for a private word and must decide whether to answer it and where, so the question is now hers to act on."
      },
      "turns": [
        {
          "event": "Jane and Elizabeth call at Purvis Lodge; Mrs. Fenwick joins the party, and the conversation turns from books to the neighbourhood's talent for knowing everyone's affairs.",
          "situationChange": "The talk turns to what the neighbourhood knows of everyone, so Harriet must keep her face steady while her friendship with Elizabeth may already be noticed.",
          "viewpointWant": "To turn the talk away from anyone's affairs, her own included.",
          "obstacle": "Mrs. Fenwick's plain interest in what everyone knows keeps bringing the talk back to the neighbourhood.",
          "characterSubtext": [
            {
              "character": "Mrs. Agnes Fenwick",
              "wantOrSuspicion": "Values plain dealing and may take a sidestep for evasion."
            }
          ]
        },
        {
          "event": "A few minutes of relative privacy leave Harriet and Elizabeth more conscious of each other than the ordinary visit would suggest.",
          "situationChange": "Harriet becomes more aware of Elizabeth than she meant to be, and of how her own feelings have moved, so the ordinary friendship she planned to keep no longer seems ordinary to her.",
          "viewpointWant": "To understand what passed between them in those few minutes, and to show nothing of it.",
          "obstacle": "The room is still full of company, and the few minutes end before either can say what she meant.",
          "characterSubtext": [
            {
              "character": "Elizabeth Bennet",
              "wantOrSuspicion": "Wants a few more minutes with Harriet than the visit allows."
            }
          ]
        },
        {
          "event": "After the visit, Jane brings Harriet a note: Elizabeth asks for a private word at Mrs. Fenwick's the next morning, or on Oakham Mount if Harriet prefers.",
          "situationChange": "Harriet holds Elizabeth's written request for a private word with two places to choose from, so she must decide whether to answer at all, and where.",
          "viewpointWant": "To understand what the request asks of her, and to decide whether to answer it.",
          "obstacle": "The note asks for a private word without saying why, so Harriet cannot tell from it what Elizabeth wants.",
          "characterSubtext": [
            {
              "character": "Elizabeth Bennet",
              "wantOrSuspicion": "Leaves Harriet the choice of place, so as not to press her."
            }
          ]
        }
      ],
      "mustNot": [
        "State the full obstacle or Elizabeth's unspoken love.",
        "Assume which earlier confidence, walk, or errand Harriet chose."
      ],
      "hook": "Harriet has the note in her hand and must decide what answer, if any, to give."
    },
    {
      "number": 4,
      "place": "Mrs. Fenwick's parlour, Meryton",
      "time": "Tuesday, 7 May 1811, ten in the morning",
      "present": [
        "elizabeth",
        "jane",
        "fenwick"
      ],
      "beats": [
        "Elizabeth's folded note reaches Harriet before the afternoon is out.",
        "Mrs. Fenwick sees the note in Harriet's hand and asks, plainly, what it says.",
        "Jane makes it possible for Harriet and Elizabeth to speak privately. Their meeting gives their acquaintance its final shape."
      ],
      "throughline": {
        "want": "To say plainly what she has come to feel, and to hear Elizabeth's answer without deciding it for her.",
        "personalStake": "Her habit of judging quickly could end an acquaintance that has come to matter more than she meant it to.",
        "opposition": "Elizabeth's caution, and a town in which a private understanding cannot easily stay private.",
        "change": "The chapter moves toward a plain understanding between them, whatever its shape, so Harriet knows what Elizabeth can offer and what she can accept."
      },
      "turns": [
        {
          "event": "Elizabeth's folded note reaches Harriet before the afternoon is out.",
          "situationChange": "Harriet now holds Elizabeth's own words, written and folded, and must decide what to do with them rather than wait for word.",
          "viewpointWant": "To read the note without letting her face show what it does to her.",
          "obstacle": "The note is written to be read slowly, and Harriet's habit is to decide what people mean before they finish.",
          "characterSubtext": [
            {
              "character": "Elizabeth Bennet",
              "wantOrSuspicion": "Is uncertain how her note will be taken."
            }
          ]
        },
        {
          "event": "Mrs. Fenwick sees the note in Harriet's hand and asks, plainly, what it says.",
          "situationChange": "Harriet is asked a direct question in front of her hostess and cannot read or answer the note in peace, so she must either tell Mrs. Fenwick something or find a way to speak to Elizabeth apart.",
          "viewpointWant": "To answer Mrs. Fenwick honestly without giving away what the note says.",
          "obstacle": "Mrs. Fenwick will not take a vague answer, and the parlour is too small for a private one.",
          "characterSubtext": [
            {
              "character": "Mrs. Agnes Fenwick",
              "wantOrSuspicion": "Values plain dealing and wants a straight answer rather than a polite one."
            }
          ]
        },
        {
          "event": "Jane makes it possible for Harriet and Elizabeth to speak privately. Their meeting gives their acquaintance its final shape.",
          "situationChange": "Harriet and Elizabeth speak without an audience for the first time, and what is said settles what their acquaintance will be from here on.",
          "viewpointWant": "To say plainly what she has come to feel, and to hear Elizabeth out without deciding for her.",
          "obstacle": "Elizabeth's caution, and the cost to both of them of anything said openly.",
          "characterSubtext": [
            {
              "character": "Elizabeth Bennet",
              "wantOrSuspicion": "Is unsure whether she has already said too much, and waits to see how Harriet takes it."
            }
          ]
        }
      ],
      "mustNot": [
        "Assume that Harriet and Elizabeth become lovers.",
        "Erase the hurt or inconvenience caused by Harriet's earlier choices.",
        "Alter the later marriages or other established events of the book."
      ],
      "hook": null
    }
  ],
  "actions": [
    {
      "key": "keep-confidence",
      "after": 1,
      "kind": "deed",
      "label": "Harriet keeps Elizabeth's confidence",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "Harriet refuses Miss Pritchard's friendly inquiry, and Elizabeth sees that Jane's disappointment has been kept private. Miss Pritchard is noticeably cooler when Harriet next enters the library.",
      "place": null,
      "present": [],
      "effects": {
        "reveals": [
          "confidence"
        ],
        "flags": [],
        "cost": "Miss Pritchard feels rebuffed when Harriet refuses to explain Jane's absence from the call, and cools towards her.",
        "standings": [
          {
            "from": "elizabeth",
            "toward": "protagonist",
            "axis": "trust",
            "word": "trusts"
          }
        ]
      }
    },
    {
      "key": "mount-walk",
      "after": 1,
      "kind": "course",
      "label": "Walk to Oakham Mount",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "Elizabeth joins Harriet on the hill, and their easy conversation draws her closer to Harriet. Mrs. Fenwick waits in vain for the visit Harriet had promised.",
      "place": "Oakham Mount",
      "present": [
        "fenwick"
      ],
      "effects": {
        "reveals": [
          "walk"
        ],
        "flags": [],
        "cost": "Mrs. Fenwick is hurt when Harriet misses their arranged call in order to walk.",
        "standings": [
          {
            "from": "elizabeth",
            "toward": "protagonist",
            "axis": "affection",
            "word": "fond"
          }
        ]
      }
    },
    {
      "key": "repeat-story",
      "after": 1,
      "kind": "deed",
      "label": "Harriet repeats Jane's story",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "The story travels back to Jane, and Elizabeth becomes guarded with Harriet. At the library Harriet glimpses a letter that seems to concern an expected gentleman.",
      "place": null,
      "present": [],
      "effects": {
        "reveals": [
          "letter"
        ],
        "flags": [],
        "cost": "Jane's private disappointment becomes a subject of Meryton conversation, embarrassing her.",
        "standings": [
          {
            "from": "elizabeth",
            "toward": "protagonist",
            "axis": "trust",
            "word": "doubts"
          }
        ]
      }
    },
    {
      "key": "speak-warmly",
      "after": 2,
      "kind": "deed",
      "label": "Harriet tells Elizabeth she likes her company",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "In the garden at Purvis Lodge, Harriet's candid pleasure is met with Elizabeth's own evident delight. Elizabeth stays beside her until another visitor comes into view.",
      "place": "The garden at Purvis Lodge",
      "present": [],
      "effects": {
        "reveals": [
          "invitation"
        ],
        "flags": [],
        "cost": null,
        "standings": [
          {
            "from": "protagonist",
            "toward": "elizabeth",
            "axis": "affection",
            "word": "fond"
          },
          {
            "from": "elizabeth",
            "toward": "protagonist",
            "axis": "affection",
            "word": "fond"
          }
        ]
      }
    },
    {
      "key": "promise-discretion",
      "after": 2,
      "kind": "deed",
      "label": "Harriet promises Elizabeth her discretion",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "Elizabeth proposes a walk that she would rather not have discussed around the neighbourhood. Harriet promises to keep it between them, and Elizabeth receives the promise with relief.",
      "place": null,
      "present": [],
      "effects": {
        "reveals": [
          "request"
        ],
        "flags": [],
        "cost": null,
        "standings": [
          {
            "from": "elizabeth",
            "toward": "protagonist",
            "axis": "trust",
            "word": "trusts"
          }
        ]
      }
    },
    {
      "key": "library-errand",
      "after": 2,
      "kind": "course",
      "label": "Visit the circulating library",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "At the library Harriet sees Jane hand Elizabeth a letter in a man's writing. The carriage returns too late for Harriet's sisters to make their call.",
      "place": "Miss Pritchard's circulating library, Meryton",
      "present": [
        "pritchard"
      ],
      "effects": {
        "reveals": [
          "letter"
        ],
        "flags": [],
        "cost": "Harriet keeps the family carriage for her errand, and her sisters miss a promised visit."
      }
    },
    {
      "key": "speak-plainly",
      "after": 3,
      "kind": "deed",
      "label": "Harriet speaks plainly about her feelings",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "Harriet goes to the proposed meeting at Mrs. Fenwick's and says what Elizabeth's company has come to mean to her. Elizabeth must answer a declaration that leaves little room for misunderstanding.",
      "place": null,
      "present": [],
      "effects": {
        "reveals": [],
        "flags": [],
        "cost": null,
        "standings": [
          {
            "from": "protagonist",
            "toward": "elizabeth",
            "axis": "affection",
            "word": "fond"
          }
        ]
      }
    },
    {
      "key": "meet-on-mount",
      "after": 3,
      "kind": "course",
      "label": "Meet on Oakham Mount",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "Harriet goes to the hill because she wants to be with Elizabeth, and lets Elizabeth choose where they can speak undisturbed. Their conversation begins on Elizabeth's preferred terms rather than with a declaration.",
      "place": "Oakham Mount",
      "present": [],
      "effects": {
        "reveals": [],
        "flags": [],
        "cost": null,
        "standings": [
          {
            "from": "protagonist",
            "toward": "elizabeth",
            "axis": "affection",
            "word": "fond"
          },
          {
            "from": "protagonist",
            "toward": "elizabeth",
            "axis": "respect",
            "word": "respects"
          }
        ]
      }
    },
    {
      "key": "go-home",
      "after": 3,
      "kind": "course",
      "label": "Go home to Purvis Lodge",
      "requires": {
        "reveals": [],
        "flags": []
      },
      "outcome": "Harriet returns home without answering the invitation. Elizabeth waits at Mrs. Fenwick's and doubts that Harriet will deal openly with her; Jane later helps arrange another meeting.",
      "place": "Purvis Lodge",
      "present": [],
      "effects": {
        "reveals": [],
        "flags": [],
        "cost": "Elizabeth waits at Mrs. Fenwick's for an answer that does not come, and Jane must explain the delay to their hostess.",
        "standings": [
          {
            "from": "elizabeth",
            "toward": "protagonist",
            "axis": "trust",
            "word": "doubts"
          }
        ]
      }
    }
  ],
  "cast": [
    {
      "key": "elizabeth",
      "name": "Elizabeth Bennet",
      "part": "A gentleman's daughter from Longbourn",
      "sheet": "Lively-eyed and quick in conversation, Elizabeth enjoys a ridiculous observation and values the company of people who can answer one. She says, 'A person may be very dull indeed without ever being silent.'",
      "worldName": "Elizabeth Bennet",
      "age": "adult",
      "role": "love-interest"
    },
    {
      "key": "jane",
      "name": "Jane Bennet",
      "part": "Elizabeth's elder sister",
      "sheet": "Beautiful and gentle in manner, Jane is generous in her opinion of others and wants those around her to be comfortable. She says, 'I am sure no unkindness was intended.'",
      "worldName": "Jane Bennet",
      "age": "adult",
      "role": null
    },
    {
      "key": "fenwick",
      "name": "Mrs. Agnes Fenwick",
      "part": "A widowed neighbour of Purvis Lodge",
      "sheet": "A neat, brisk woman with a taste for plain dealing, Mrs. Fenwick values dependable company and a properly observed engagement. She says, 'One may forgive a late visitor and still require an explanation.'",
      "worldName": null,
      "age": "adult",
      "role": "confidant"
    },
    {
      "key": "pritchard",
      "name": "Miss Anne Pritchard",
      "part": "Keeper of the Meryton circulating library",
      "sheet": "A watchful woman with ink on her fingers, Miss Pritchard likes a brisk trade and considers conversation an agreeable part of it. She says, 'A book returned on time is a pleasure I never expect.'",
      "worldName": null,
      "age": "adult",
      "role": null
    }
  ],
  "threads": [
    {
      "key": "will-they",
      "kind": "will-they",
      "question": "Will Harriet Long and Elizabeth Bennet find a way to be together?",
      "answer": {
        "target": null,
        "text": "Elizabeth loves Harriet, but has held back because two women cannot marry or openly establish a recognized household together, and she fears that talk about their attachment would damage Harriet's prospects and distress her family. She wants a private attachment freely chosen by them both, not a declaration that Harriet has not understood the cost of making.",
        "details": [
          {
            "key": "obstacle",
            "text": "Their attachment cannot have the public standing of a marriage; discovery would invite gossip and could injure Harriet's prospects and family."
          },
          {
            "key": "hidden-feeling",
            "text": "Elizabeth loves Harriet and wishes to be with her privately, but will not ask her to accept that life without understanding its limits."
          }
        ]
      },
      "suspects": [],
      "reveals": [
        {
          "key": "confidence",
          "text": "Elizabeth asks Harriet not to repeat Jane's small disappointment over a neglected call; she remarks that a story grows remarkably quickly once it leaves one's own hands.",
          "meaning": "Elizabeth is alert to the harm that even ordinary neighbourhood talk can do.",
          "pointsTo": "the-obstacle"
        },
        {
          "key": "walk",
          "text": "On Oakham Mount, Elizabeth takes Harriet's hand over a rough patch and keeps it a moment longer than necessary, then looks towards the path below.",
          "meaning": "Her tenderness is real, but she is conscious of who might see it.",
          "pointsTo": "their-heart"
        },
        {
          "key": "invitation",
          "text": "After Harriet speaks warmly, Elizabeth chooses to remain with her in the garden, though Jane is ready to leave; when another visitor approaches, she steps a little farther away.",
          "meaning": "Elizabeth seeks Harriet's company while guarding the appearance of their closeness.",
          "pointsTo": "their-heart"
        },
        {
          "key": "request",
          "text": "Elizabeth asks Harriet to let a projected walk remain their own affair, adding that she would rather not hear it made into a neighbourhood anecdote.",
          "meaning": "Elizabeth wants time alone with Harriet and fears the stories others might make of it.",
          "pointsTo": "the-obstacle"
        },
        {
          "key": "letter",
          "text": "Harriet sees Jane pass Elizabeth a letter in a man's hand and hears Jane say, 'He quite expects you.'",
          "meaning": "The letter concerns a bookseller's order, not a suitor or an engagement.",
          "pointsTo": "the-misreading"
        }
      ],
      "proofNeeded": 2,
      "opensIn": 1,
      "resolvesIn": 4,
      "outcomes": [
        {
          "key": "understood",
          "when": {
            "kind": "revealed",
            "thread": "will-they",
            "atLeast": "proof"
          },
          "line": ""
        },
        {
          "key": "by-events",
          "when": {
            "kind": "not",
            "rule": {
              "kind": "revealed",
              "thread": "will-they",
              "atLeast": "proof"
            }
          },
          "line": "Elizabeth's note says plainly that she loves Harriet but cannot offer her a marriage or an acknowledged household. She asks no promise, only that Harriet understand why she has been afraid to speak and what their being together would require."
        }
      ]
    }
  ],
  "signature": null,
  "book": {
    "bonds": [],
    "notes": [
      {
        "key": "elizabeth",
        "note": "The second Bennet daughter."
      },
      {
        "key": "jane",
        "note": "The eldest Bennet daughter."
      }
    ]
  },
  "length": "short",
  "canon": "keep"
};

export const ROMANCE_SHORT: StoryPlan = {
  ...ROMANCE_SHORT_BASE,
  hero: {
    pronouns: "she/her",
    standing: "At twenty-three, Harriet is the eldest of five at Purvis Lodge and moves in Meryton's neighbourhood.",
    externalWant: "To learn whether Elizabeth wants her company before she commits herself.",
    personalWant: "To be met as a person, not treated as a convenient match.",
    fear: "Being turned away with nowhere to go.",
    thingAtRisk: "Her standing with Elizabeth and her place at Purvis Lodge.",
    whyItMatters: "Her brother's fees depend on her wages.",
    contradiction: "She decides what people mean before they finish, then avoids asking what she most needs to know.",
    vulnerability: "Her family's finances depend on her keeping her place at Purvis Lodge.",
    speech: "She turns a question she dislikes into a joke, and breaks off when she is moved.",
  },
  acts: ROMANCE_SHORT_BASE.acts.map((act) => ({
    ...act,
    turns: act.turns?.map((turn) => ({
      ...turn,
      attempt: turn.attempt ?? turn.event,
      problemCreated: turn.problemCreated ?? `${turn.obstacle} remains unresolved.`,
    })),
  })),
};

const chapters: { place: string; time: string; present: string[]; beats: string[] }[] = [
  { place: "The Lodge parlour, breakfast", time: "A Monday in November, a grey morning", present: ["charlotte"], beats: ["Mrs. Long reads out the list of neighbours expected at Netherfield.", "Charlotte calls early with news of a stranger in the lane."] },
  { place: "The Meryton circulating library", time: "Wednesday, late morning", present: ["ashby", "denny"], beats: ["Harriet finds Mr. Ashby choosing a book he does not read.", "Captain Denny comes in out of the rain with an opinion of him."] },
  { place: "Netherfield, the long gallery", time: "Friday evening, before the dinner", present: ["ashby", "charlotte"], beats: ["The company is shown the house, and Mr. Ashby falls behind to look at the portraits."] },
  { place: "The road to Oakham Mount", time: "Sunday, after church", present: ["ashby", "denny"], beats: ["The walkers divide at the stile; Captain Denny takes the longer path and talks the whole way."] },
  { place: "Lucas Lodge, the card table", time: "Tuesday evening", present: ["charlotte", "denny", "fenwick"], beats: ["Mr. Fenwick makes a fourth and wins with a quiet exactness that is remarked on later."] },
  { place: "Purvis Lodge, the back stair", time: "Thursday, near dusk", present: ["fenwick", "ashby"], beats: ["A letter arrives for Mrs. Long, and is carried upstairs unread by the person who most wants to read it."] },
  { place: "The Netherfield ball", time: "Saturday night, from the first set", present: ["ashby", "denny", "fenwick", "charlotte"], beats: ["The first set is danced; the second is not."] },
  { place: "The shrubbery behind Netherfield", time: "The same night, by lanternlight", present: ["ashby", "charlotte"], beats: ["The air outside is cold; there are voices at the corner that stop when she turns it."] },
  { place: "Purvis Lodge, Harriet's room", time: "Sunday, a sleepless dawn", present: ["charlotte", "ashby"], beats: ["A note is brought up with the hot water, and left unopened for an hour."] },
  { place: "The Meryton assembly rooms, the end of the night", time: "Twelfth Night, near midnight", present: ["ashby", "fenwick", "charlotte"], beats: ["The candles go out along the wall one at a time."] },
];

const hooks = [
  "Charlotte says the stranger crossed the lane to avoid being introduced.",
  "Captain Denny says he knows all there is to know of the gentleman, and will tell it at the ball.",
  "A servant lowers his voice when Mr. Ashby's name is spoken in the hall.",
  "The stile is empty when she comes back to it.",
  "Mr. Fenwick folds his hands over a ledger and asks, pleasantly, how long Mr. Ashby means to stay.",
  "She can hear Mr. Fenwick's voice from the landing, and Mr. Ashby's, answering low.",
  "The second set is called, and Mr. Ashby is no longer in the room.",
  "Someone is calling her name from the dark end of the walk.",
  "The note is in a hand she knows, and is two lines long.",
  null,
];

const mediumActs: StoryPlan["acts"] = chapters.map((c, i) => ({
  number: i + 1,
  place: c.place,
  time: c.time,
  present: c.present,
  beats: c.beats,
  mustNot: i < 9 ? ["Do not say what binds Mr. Ashby to anyone, or what he truly feels."] : [],
  hook: hooks[i],
}));

/** What each chapter's two actions are: an open deed that warms things and a guarded course that cools them. */
const rows: { deed: [string, string, string]; course: [string, string, string, string?] }[] = [
  { deed: ["greet-stranger", "Harriet crosses the lane to greet the stranger", "He raises his hat, hesitates, and gives his name."], course: ["avoid-lane", "Take the long way round by the church", "The church path is quiet, and she is not as pleased about it as she expected."] },
  { deed: ["share-book", "Harriet recommends him the book she liked best", "He takes it with both hands, as if it might be taken back."], course: ["listen-denny", "Stay by the window and hear what Captain Denny has to say", "Captain Denny has a great deal to say, and says it twice.", "Mr. Ashby is not asked to join in, and does not offer"] },
  { deed: ["ask-portrait", "Harriet asks him whose portrait he is looking at", "He names a brother, and the room is quiet for a moment after."], course: ["join-dinner", "Go in to dinner with the Netherfield party", "The table is long and the talk is of horses."] },
  { deed: ["wait-stile", "Harriet waits for him at the stile", "He comes up the path slowly, and does not pretend to be surprised."], course: ["follow-denny", "Follow Captain Denny on the longer path", "Captain Denny talks of dances, and of Mr. Ashby, and of dances.", "Mr. Ashby sees them go together and says nothing to either"] },
  { deed: ["watch-fenwick", "Harriet watches Mr. Fenwick's hands while he deals", "The attorney deals as he does everything, to the exact edge of the rules."], course: ["partner-denny", "Cut in as Captain Denny's partner", "They lose handsomely and Captain Denny is delighted."] },
  { deed: ["carry-letter", "Harriet carries her mother's letter up herself", "She reads the direction and does not break the seal, and is surprised at the effort."], course: ["listen-landing", "Stay on the landing and listen", "The voices drop whenever a board creaks, and she does not learn what she hoped."] },
  { deed: ["take-second-set", "Harriet takes the second set with Mr. Ashby", "He dances well and says so with his feet."], course: ["sit-out", "Sit out the second set with Charlotte", "Charlotte says nothing at all, with great kindness."] },
  { deed: ["follow-voices", "Harriet follows the voices round the corner", "Mr. Ashby is there, with his back to a wall and his hat in his hand."], course: ["turn-back", "Turn back into the lit rooms", "The ball goes on behind her, bright and a little loud."] },
];

/** Where a guarded course opens the next chapter, for the chapters whose course goes somewhere else. */
const COURSE_PLACES: (string | null)[] = [null, null, "The Netherfield dining-room", null, null, "The Purvis Lodge landing", null, null];

const warm = (c: number) =>
  c % 2 === 1
    ? [standing("ashby", "protagonist", "trust", "trusts")]
    : [standing("ashby", "protagonist", "affection", "fond"), standing("protagonist", "ashby", "affection", "fond")];
const cool = (c: number) => (c % 2 === 1 ? [standing("ashby", "protagonist", "trust", "unsure")] : [standing("ashby", "protagonist", "affection", "indifferent"), standing("protagonist", "ashby", "affection", "indifferent")]);

const mediumActions: StoryPlan["actions"] = [
  ...rows.flatMap((row, i) => {
    const c = i + 1;
    const proof = ["attorneys-door", "last-dance", "lane-and-dog", "locked-drawer"][i];
    const misread = ["denny-hint", undefined, "borrowed-lady"][i];
    return [
      mk({ key: row.deed[0], after: c, kind: "deed", label: row.deed[1], effects: { reveals: proof ? [proof] : [], flags: [], cost: null, standings: warm(c) }, outcome: row.deed[2] }),
      mk({
        key: row.course[0],
        after: c,
        kind: "course",
        label: row.course[1],
        place: COURSE_PLACES[i],
        effects: { reveals: misread ? [misread] : [], flags: [], cost: row.course[3] ?? null, standings: cool(c) },
        outcome: row.course[2],
      }),
    ];
  }),
  mk({
    key: "say-it-all",
    after: 9,
    kind: "deed",
    label: "Harriet tells Mr. Ashby plainly what she feels",
    effects: {
      reveals: [],
      flags: [],
      cost: null,
      standings: [standing("ashby", "protagonist", "affection", "fond"), standing("ashby", "protagonist", "trust", "trusts"), standing("protagonist", "ashby", "affection", "loves")],
    },
    outcome: "She says it between the last candle and the door, and he does not pause before he answers.",
  }),
  mk({
    key: "hold-back",
    after: 9,
    kind: "deed",
    label: "Harriet answers him guardedly, and waits",
    effects: { reveals: [], flags: [], cost: null, standings: [standing("ashby", "protagonist", "trust", "unsure")] },
    outcome: "Her answer is civil and careful, and he takes it with a small bow.",
  }),
  mk({
    key: "go-home",
    after: 9,
    kind: "course",
    label: "Leave before the last dance",
    place: "The road home from Meryton, in the dark",
    effects: { reveals: [], flags: [], cost: "Meryton talks of her leaving", standings: [standing("protagonist", "ashby", "affection", "indifferent"), standing("ashby", "protagonist", "affection", "indifferent")] },
    outcome: "Charlotte hands her her pelisse and asks nothing.",
  }),
];

export const ROMANCE_MEDIUM: StoryPlan = {
  ...ROMANCE_SHORT,
  title: "The Season at Netherfield",
  hook: "A stranger who crosses the lane to avoid an attorney, ten chapters, and a ball in the middle.",
  question: "Will Harriet Long and Mr. Ashby end up together before Twelfth Night?",
  stakes: "By Twelfth Night Harriet's mother will have chosen for her, and Mr. Ashby will have left Hertfordshire.",
  blurb:
    "Hertfordshire, the winter the Netherfield rooms were let. Harriet Long has watched five seasons come and go from the Lodge window, and the stranger who crosses the lane to avoid being introduced is the first to make her look twice. Captain Denny knows everything about him, and says so. Mr. Fenwick knows more, and says nothing. Between a ball and a Twelfth Night assembly, Harriet must decide what she will risk saying first.",
  threads: [
    {
      ...ROMANCE_SHORT.threads[0],
      question: "Will Harriet Long and Mr. Ashby end up together before Twelfth Night?",
      reveals: [
        ...ROMANCE_SHORT.threads[0].reveals,
        { key: "locked-drawer", text: "Mr. Ashby's valet mentions that his master keeps a drawer locked that he has never once been seen to open.", meaning: "The drawer holds the old debt's papers, which Ashby cannot bring himself to burn or to answer.", pointsTo: "the-obstacle" },
        { key: "borrowed-lady", text: "A lady in a Derbyshire hand writes to Netherfield, and Mr. Ashby answers by return of post.", meaning: "She is Fenwick's niece, who has been told nothing, and the letters are courtesy and not courtship.", pointsTo: "the-misreading" },
      ],
      proofNeeded: 3,
      resolvesIn: 10,
    },
  ],
  acts: mediumActs,
  parts: [
    { title: "A Stranger in the Lane", from: 1, to: 3, purpose: "Harriet meets Mr. Ashby, and he is easier to be silent with than anyone." },
    { title: "The Longer Path", from: 4, to: 6, purpose: "Captain Denny talks and Mr. Fenwick listens; what Harriet hears begins to point two ways." },
    { title: "The Ball", from: 7, to: 8, purpose: "The ball turns the story: someone leaves the floor and someone follows." },
    { title: "Twelfth Night", from: 9, to: 10, purpose: "What was held back has to be said or left unsaid." },
  ],
  actions: mediumActions,
  length: "medium",
};

// --- the world they are planned in ----------------------------------------------------------------------------------------------

/** The Pride and Prejudice world as the planner reads it, from hand-written sheets: no database, no book text. */
export function romanceWorld(): WorldMaterial {
  return {
    id: "eval-austen",
    name: "Pride and Prejudice",
    rating: "everyone",
    profile: [
      { field: "period", text: "Regency Hertfordshire, 1811 to 1813: assembly rooms, morning calls, carriages, the militia quartered at Meryton." },
      { field: "setting", text: "Country neighbourhoods where an income, an entail or a first impression decides a family's year; marriage is the plot of everyone's life." },
    ],
    voice: [],
    characters: [
      { name: "Elizabeth Bennet", description: "The second Bennet daughter, quick and observant, who trusts her own judgement of people more than she should." },
      { name: "Jane Bennet", description: "The eldest Bennet daughter, gentle and slow to think ill of anyone." },
      { name: "Charlotte Lucas", description: "Elizabeth's friend, plain-spoken and practical, twenty-seven, with few prospects." },
      { name: "Captain Denny", description: "An officer of the militia quartered at Meryton, lively and a great dancer." },
      { name: "Lydia Bennet", description: "The youngest Bennet daughter, fifteen, headstrong and fond of officers." },
      { name: "Mr. Charles Bingley", description: "A wealthy, good-natured gentleman who has taken Netherfield." },
      { name: "Mr. William Collins", description: "A clergyman, the Bennets' cousin, long-winded and eager to please." },
    ],
    places: [
      { name: "Meryton", description: "The market town with the assembly rooms, the circulating library and the militia's lodgings." },
      { name: "Netherfield", description: "The large house let to Mr. Bingley, with a long gallery and a ballroom." },
      { name: "Oakham Mount", description: "A hill walk above Meryton, a favourite morning's exercise." },
    ],
  };
}

/** The same world's characters as casting reads them: ages, and what the book gives of them. */
export function romanceCasting(): CastingMaterial {
  const person = (name: string, age: "adult" | "minor" | "unknown", mentions: number, description: string) => ({
    name,
    description,
    mentions,
    age,
    dead: false,
    summary: description,
    traits: "",
    wants: "",
    fears: "",
    speech: "",
    hasSecret: false,
    tensions: [],
  });
  return {
    candidates: [
      person("Elizabeth Bennet", "adult", 90, "The second Bennet daughter."),
      person("Jane Bennet", "adult", 60, "The eldest Bennet daughter."),
      person("Charlotte Lucas", "adult", 30, "Elizabeth's friend."),
      person("Captain Denny", "adult", 12, "An officer of the militia."),
      person("Lydia Bennet", "minor", 40, "The youngest Bennet daughter, fifteen."),
      person("Mr. Charles Bingley", "adult", 50, "A good-natured gentleman."),
      person("Mr. William Collins", "adult", 25, "A clergyman."),
      person("Georgiana Darcy", "unknown", 8, "Mr. Darcy's sister; the book gives no age."),
    ],
    bonds: [],
    allNames: [],
  };
}
