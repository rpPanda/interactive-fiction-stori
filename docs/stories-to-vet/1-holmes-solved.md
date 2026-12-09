# The Note in Blue Paper

*Story 1 of 5 · Holmes · ending: solved*

| | |
|---|---|
| World | The Adventures of Sherlock Holmes |
| Protagonist | Tom Varley: A cab driver who owes money to the wrong man |
| Tone, narration | grim; second person |
| Choices taken | `search-alley` → `accuse-hester` |
| Ending | **solved** |
| Story ID | `7e0c4db0-4cbc-421a-95fd-90173f0bba61` |
| Plan | story.plan, story.plan.leaks: $0.047, 155 s |
| Telling | 12 calls (8 chapters written, 5 of them never read): $0.227, 307 s from start to ending |
| Total | **$0.274**; of which $0.149 on chapters written ahead for choices not taken |
| Length read | about 4616 words |
| Failed calls | story.title: Cannot connect to API: Connect Timeout Error (attempted address: api.openai.com:443, timeout: 10000ms); story.title: Cannot connect to API: Connect Timeout Error (attempted address: api.openai.com:443, timeout: 10000ms) |

> A paid cabman's debt has vanished from a pawnbroker's desk, and the man who lent him the money intends to make him pay again.

**Odd things noticed** (by the agent that ran it, before you read it):

- **Chapter 1 is titled "Chapter 1".** Its title call (Luna) could not reach OpenAI: two connection timeouts, logged as unpriced failures in `model_call`, so code used its own fallback. The story calls name their model and have no fallback provider.
- **An off-page event the reader never saw.** In chapter 2 Tom says "I saw him after six, and asked whether he had left the note here." That conversation is the path the reader did *not* choose (`question-pike`); the writer invented it as background.
- **The motive never reaches the page.** The plan's motive (Pike held Hester's sewing machine against her debt) is not in the final chapter. Hester says only "I thought I could sell it." The director's last brief carries the ending, the question and `secrets.truth`, but not `secrets.motive` or `secrets.means`; this plan's truth paragraph left the sewing machine out.
- **An invented person given a second role.** The plan's cast has Mrs. Eliza Finch as a key-cutter, and its truth mentions an unnamed sister of Pike's with a pawned watch. The prose makes Mrs. Eliza Finch the sister, and never shows a key-cutter, so the plan's means (a duplicate key ordered from Finch) becomes Hester filing a key herself. Nothing checks the prose against the cast.
- **The truth is completed by a written account.** Hester confesses aloud, then Watson reads her written statement out. Stories 2 and 3 also end on a written account.
- **The remembered choice lines read flat:** *"Tom searched the rear alley ..." Tom had searched the rear alley.* (and "Tom" in a second-person story).
- Good: canon kept (Jabez Wilson's shop in Saxe-Coburg Square, from "The Red-Headed League"); Watson helps but does not solve it; the clue in the coal-box is placed plainly and never explained until the end.

## 1. Chapter 1

The clock of St. Saviour’s was striking seven as you came into Saxe-Coburg Square. A thin rain had fallen since dusk, and the lamps showed a crooked reflection upon the stones. You had left your cab in the yard before coming on foot, for there was no fare to be had in that quarter at such an hour, and you could not afford to pay for the horse’s standing.

Mr. Wilson’s shop was still open. Through the window you could see the red head and broad shoulders of the proprietor behind his counter, and a gentleman standing opposite him with his hat in his hand. Miss Vale was at a high desk near the wall, ruling a line in a book. A little bundle of black cloth lay beside her.

Wilson looked up when the bell over the door sounded.

“Ah, Varley,” he said. “You have come for your paper.”

“Yes, sir. You said seven o’clock.”

“So I did. Dr. Watson, this is Mr. Varley, of whom I was speaking. The matter will take but a minute.”

The gentleman inclined his head to you. He had a heavy moustache and a kindly, attentive face, though there was nothing in his manner to suggest that he expected you to speak. Wilson took a key from his waistcoat pocket and went to a desk at the inner end of the counter. Miss Vale closed her book and stood aside for him.

You watched him unlock the desk and raise the lid. There were several packets within, a pen-tray, and a small ledger with a broken strap. From beneath the ledger he drew a blue wrapper, folded twice and fastened with a round red seal.

“That is it,” he said, holding it up. “I put it here with my own hand.”

He broke the seal with his thumb, unfolded the paper, and shook it over the counter. Nothing fell out.

For an instant he continued to hold it by one corner. Then he laid it flat and passed his hand over the inside. You could see the three clean folds and a faint mark where the seal had pressed through.

“Where is it?” you asked.

Wilson turned the wrapper over. He looked inside the desk, lifted the ledger, and removed the packets one by one. Miss Vale came round to his side and held the lamp nearer, while he ran his fingers along the back and sides of the compartment.

“It cannot have got behind,” he said. “There is no space.”

He took out the pen-tray nevertheless, and you heard the pens rattle as he set it down. Beneath it lay a ruler and two loose bills, but no note.

“The paper was safe in my desk this afternoon,” said Wilson. “I saw it before I put it in the wrapper. I sealed it myself and locked the desk.”

“You have had the key?” asked Watson.

Wilson displayed it on his palm.

“Ever since. I have not left the shop, except to step into the passage for a bucket of coal.”

Miss Vale put down the lamp. There was ink on the first two fingers of her right hand, and a small puncture from a needle showed on the other.

“I entered the payment myself,” she said. “The book is here, Mr. Wilson.”

She opened the cash-book at a page near the end and pushed it towards him. Wilson bent over it, his thick forefinger moving down the column. You came close enough to read your own name and the amount beside it: eight pounds ten shillings.

“There,” he said. “Paid this afternoon, in full. I shall not deny that.”

“Pike will have his money, then,” you said. “But what am I to have?”

“Your note ought to have been cancelled and handed to you. Pike left it with me for that purpose when the payment was made.”

“And if it is not cancelled?” Watson asked.

Wilson’s finger remained on the entry. “It bears Varley’s signature.”

Watson looked at you. “The entry is evidence of the payment, and Mr. Wilson can speak to it. But while the note is outstanding, Pike may still put it forward and press his claim.”

You had counted the money twice before bringing it that afternoon. There had been silver in a paper twist, and a sovereign which you had kept separate for fear of losing it through the hole in your pocket. Wilson had tested the sovereign against the counter and Miss Vale had written the entry while you waited.

“His men came to me on Saturday,” you said. “Two of them, outside the yard. They said if I did not pay, they would have a word with my stablekeeper and persuade him not to let me take the cab out. I told them I should pay today.”

“Then your stablekeeper knows nothing of the payment?” said Watson.

“He knows I was to bring it. His gate shuts at half-past seven. I had meant to show him the note before he went in.”

Wilson shut the cash-book with some force. “I shall give you a written statement. I will not have it said that a man paid me and got no credit for it.”

“Thank you, sir. But I should like the note as well.”

“So should I,” said Wilson. “It is my name that will suffer if papers go missing from this shop.”

Miss Vale drew the black cloth towards her and folded a loose edge beneath the string. “I have sewing to take home tonight,” she said. “I do not wish to lose my place here, Mr. Wilson. You know what was in the desk when I entered the payment.”

“I know what I put there afterwards,” he replied.

Watson rested a hand upon the counter. “Let us be precise about what was seen. Mr. Wilson, who has been in the shop and the passage behind it since you locked the desk?”

Wilson considered. “Miss Vale has been here all the afternoon, except when she took a parcel to the room behind. Mrs. Tully, who cleans for me, came through the shop at half-past four and went out by the back. There was the coalman, too; he brought two sacks as far as the passage. He did not come into the shop.”

“Could he have come in without your seeing him?”

“I was serving a customer. The door between was open.”

“And the customer?”

“A woman with a brooch to pledge. I do not know her name until I look in the book. There were others before her.”

Miss Vale said, “The boy from the stationer’s brought the ink. He came by the front and waited at the counter while I paid him.”

“And Pike?” you asked.

Wilson rubbed his chin. “I saw him at the back door at about five. I did not speak to him.”

“Was the door locked?” said Watson.

“Not until the coal was in. It stands open a good deal during the day. The passage runs behind these premises, and there is a door from it into the yard.”

Watson asked to see the passage, and you went with him while Wilson led the way. Miss Vale followed with the lamp. The narrow floor was of brick, worn smooth in the middle, and the air smelled of damp sacking. A coal-scuttle stood against one wall; opposite it was the door into the shop. Beyond that, three shallow steps led to the back door.

Wilson tried the back door. It was fastened. He showed Watson the bolt, then pointed to the yard door farther along, which had a latch but no lock on the passage side.

“Mrs. Tully went that way,” he said. “The coalman came by the other.”

You looked back towards the shop, where the open desk was visible in a strip of gaslight. Wilson had left the blue wrapper lying on the counter. From where you stood it looked like an ordinary folded sheet, ready for a letter.

Miss Vale set the lamp on the lowest step. You stooped beside Watson, and in its light saw a few grains of brass near the threshold, with a smear of pale wax on the brick beside them. Above the roofs, the church clock began to strike the quarter; there was a quarter of an hour before the stable-yard gate would be shut.

**Choices offered:**

- **Chosen:** Search the rear alley *(Risk: Pike’s men frequent the passage and may corner Tom there.)*
- Question Pike *(Risk: Pike may learn that Tom is investigating him and warn his men.)*
- Visit the key-cutter *(Risk: The journey costs Tom his chance to watch Pike’s office before his men disperse.)*

*Tom searched the rear alley, where every doorway offered a place to hide.* Tom had searched the rear alley.

## 2. Behind the Shops

At eight o’clock the church clock struck above the roofs while you stood with Watson and Wilson at the back door of the shop. For three-quarters of an hour you had searched the desk and the passage without finding the note. Miss Vale had gone home with her sewing, and the light which came through the shop doorway fell upon her empty stool.

Wilson drew back the bolt. The door opened upon a narrow alley, where rain-water had collected in the hollows between the stones. A coal-box stood against the wall, its lid tipped back and a broken sack hanging over one corner. There was a small gas-lamp farther along the alley, but its light did not reach the box.

“The coalman filled it this afternoon,” said Wilson. “He carried two scuttles through to the passage, and I sent him away with the sacks.”

Watson took the lamp from the step. “Will you stand by the door, Mr. Wilson? If anyone comes along, you can tell us.”

Wilson stationed himself at the threshold, with one hand on the door. You went with Watson to the box. The lid had been repaired with a strip of tin, and the hasp was bent so that it would not lie flat. Watson set the lamp on the stones, and you raised the sack clear of the opening.

The coal rose almost to the rim. There were large pieces on top, still wet from the rain, and a black dust which came off on your fingers. Watson held the lamp while you took out several lumps and laid them in a row against the wall. A torn label and a piece of string lay among them; underneath was a layer of smaller coal.

You had not seen the stablekeeper that evening. His gate would have been shut half an hour before, and you rubbed your thumb against the side of the box, thinking of the note you had meant to show him.

“Have you room to reach the bottom?” Watson asked.

You pushed up your sleeve and put your arm down between the coal and the wooden side. The rough edge caught your cuff. Your fingers touched a folded scrap, and you brought it out with a little shower of dust.

It was a twist of paper, pinched at one end and open at the other. On its outer fold was a black V with a dot between the arms, the mark which Hester Vale set against bookings in Wilson’s cash-book. You held it under the lamp, then unfolded it upon the lid. Several bright brass filings lay in the paper; more were scattered on the coal beneath.

Watson put the lamp closer. The filings were fresh and yellow, some no larger than grains of sand. Beside them lay a small lump of pale wax. You picked it up by its edge and found an impression on the upper surface: a long stem ending in the shape of a key’s bit, with two square cuts and a rounded notch at the corner.

“Mr. Wilson,” said Watson, “will you let us see the key of your desk?”

Wilson turned from the alley long enough to take it from his waistcoat pocket. He brought it to you, then went back to his place at the door. Watson laid the key beside the wax. The two square cuts and the rounded notch were in its bit, and a little nick on the edge appeared also in the impression.

You held both close to the lamp. The brass had worn smooth where Wilson’s fingers gripped the bow. You gave him back the key and set the wax beside the twist of paper.

“Is there anything else down there?” Watson asked.

You took out more coal, working carefully about the place where the filings had lain. Watson examined the bottom of the box with the lamp, and you ran your hand along each of its wooden sides. There was dust in the corners and a nail which had come through a board, but no note. You put the coal back piece by piece.

Wilson took an envelope from his pocket, and Watson folded the twist and the wax into it. By then your hands were black to the wrists, and a little rain had begun to fall again.

“Come in,” said Wilson. “We can look at them on the counter.”

He stepped aside for you. As you raised the lamp, you saw two men at the far end of the alley, where it joined the wider street. They were the men who had come to you outside the stable-yard on Saturday. One stopped, caught the other by the sleeve, and pointed towards the coal-box. Both looked directly at you.

You went quickly through the door behind Watson. Wilson followed and shot the bolt. The lamp shook in your hand, throwing the shadow of the coal-scuttle across the passage wall.

“They have seen us,” you said.

Watson glanced towards the bolted door, but did not go back. He carried the envelope into the shop, where Wilson turned up the gas. You had scarcely reached the counter when you saw a folded sheet of paper lying on the floor inside the front door. Wilson stooped and picked it up.

“It was not there when we went out,” he said.

Your name was written on the outside. You opened it and read:

“Varley,—You will pay the eight pounds ten shillings by nine o’clock tonight. If it is not paid, I shall see that you do not take the cab out of the yard again.

“PIKE.”

You laid the letter on the counter beside the envelope.

“I paid it this afternoon,” you said.

“I know you did.” Wilson pulled the cash-book towards him and opened it at your entry. “There is the amount, and there is the date. I shall write you the statement I promised.”

He drew a sheet towards him, but Watson put a hand on the book.

“Before you begin, Mr. Wilson, I should like to be clear about the time at which you saw Pike. Was it before you locked the note in your desk, or afterwards?”

Wilson looked at the entry, though it gave no hour. “Afterwards. I put the note away not long after Varley paid me. It was about five when I saw Pike by the back door.”

“And the desk remained locked until Mr. Varley came at seven?”

“Yes.”

“You saw Pike near the door during that interval, then.”

“I did. I told you I saw him there.”

“Pike told me he had not been near the shop today,” you said. “I saw him after six, and asked whether he had left the note here. He said he had, but that he had not been here himself.”

Wilson sat down heavily upon the stool. “I saw him at five, whatever he said to you. I did not speak to him, and I did not see him come into the passage.”

Watson drew out his watch and set it on the counter. Its face showed twenty minutes to nine. He asked Wilson to write down the time at which the note had been put away, and the times at which the people named earlier had come to the premises. Wilson considered each in turn, rubbing his pen against the rim of the inkstand before he wrote.

You washed your hands in a basin behind the counter, but the coal dust remained in the creases of your palms. When Wilson had finished the list, he wrote his statement of your payment and signed it. You folded it carefully and put it inside your coat.

The letter from Pike remained open. You read the last line again, then looked at the envelope containing the twist and the wax.

“If you wish to make an accusation,” said Watson, “I would suggest that Lestrade should hear it. He will want an account of what each person saw. But I cannot choose for you, Varley. You may wait, or you may search again.”

The church clock began to strike the quarter, and its last stroke died away over the shop. Five minutes later Watson looked at his watch. Pike’s letter lay between you, with the hour of nine written plainly upon it.

**Choices offered:**

- **Chosen:** Accuse Hester *(Risk: If the evidence is insufficient, the accusation may warn her without securing the note.)*
- Accuse Pike *(Risk: A mistaken accusation will give Pike an excuse to turn the stablekeeper against Tom.)*
- Wait and watch the shop *(Risk: The thief may already be away, leaving Tom exposed to Pike's deadline.)*
- Search for the note *(Risk: Pike's men may catch Tom in the passage, and the search will delay any confrontation.)*

*Tom Varley accused Hester.* Tom Varley had named Hester in the matter of the note.

## 3. A Name in Ash

The church clock struck nine while you stood at Wilson’s counter with Pike’s letter before you. Lestrade had spread the twist of paper and the lump of wax upon a sheet of newspaper. He examined them with a small glass, then laid the glass down and looked at you.

“You wished to make an accusation, Mr. Varley. Against whom?”

“Miss Vale.”

Wilson drew a quick breath. “You had better be careful, Varley. She has been in my employment these two years.”

“I chose to search the alley,” you said. “In the coal-box I found that paper with her mark on it, and the brass filings inside. The wax was beside it.”

“The mark is a V with a dot,” said Lestrade. “You know it to be hers?”

“I have seen her put it in the cash-book.”

Wilson opened the book and turned several leaves. There were four such marks on one page and three on the next. The dot in each was set low between the arms of the V.

“She uses it for bookings which are to be entered again in the pledge-book,” he said. “It saves her turning back through the whole page.”

Watson brought the lamp nearer. “There is also the impression of your desk key. We compared the two in the alley.”

Lestrade held out his hand for the key. Wilson gave it to him, and he placed its bit upon the wax without pressing. The two square cuts and the rounded notch lay over the corresponding marks.

“You have had this key since you locked the desk?” asked Lestrade.

“In my pocket.”

“And before that?”

Wilson passed his hand over his red hair. “It is generally in my pocket.”

“Not always, then?”

“I cannot swear to every minute of every day.”

Lestrade returned the key. “The paper and the wax were found together. That may mean a good deal, or very little. Your clerk’s mark could be copied, and I should not care to tell a magistrate that no one but she could have obtained a scrap of her paper.”

“She knew the note was in the desk,” you said. “She saw me pay, and she was here when Mr. Wilson put it away.”

“So were others in and out of the premises. Tell me what you can establish, not what you fancy.”

You put your hand inside your coat and felt the folded statement Wilson had given you. “I want her asked about it, at any rate.”

Watson took a sheet from the counter and wrote a few lines. Wilson supplied Miss Vale’s address, and Watson folded the note.

“I shall fetch her,” he said.

He went out, leaving you with Wilson and Lestrade. The gas hissed over the counter. Wilson gathered the packets from his open desk and set them in a row, though he had already searched each one. Lestrade read Pike’s demand, examined the signature, and put the letter back without comment.

Watson returned with Miss Vale a little after the quarter. She had put on a dark mantle over her dress, and her sewing was wrapped in the black cloth you had seen that evening. She set the bundle on her stool when Wilson asked her to come behind the counter.

Lestrade showed her the paper twist.

“Is that your mark, miss?”

She looked at it without touching it. “It resembles mine.”

“Did you put it there?”

“I cannot say. I use a great deal of paper.”

Wilson turned the cash-book towards her. “These are yours, Hester.”

“Yes, Mr. Wilson. I entered them.”

Lestrade placed the wax beside the twist. Her ink-stained fingers closed on the edge of the counter.

“Where did you find that?” she asked.

“In the coal-box,” you said.

She looked at you, then at Wilson. “Anyone could have put it there.”

“Quite so,” said Lestrade. “Did anyone ask you for paper this afternoon?”

“The stationer’s boy had the money for the ink wrapped in a scrap. I could not say what was on it.”

Wilson lifted the paper. “This is from one of the sheets we use for small packets. The boy had a piece torn from the cash-book. I remember it, because I had to mend the page.”

Miss Vale put her hands beneath her mantle. “Then I was mistaken.”

Lestrade spoke as if he were asking the price of an article. “Have you a key to this desk?”

“No.”

“Have you ever had one?”

“No.”

Wilson moved the key on the counter with his forefinger. “I gave you mine on Saturday, Hester, to get out the old pledge-book. I had forgotten it until now.”

Her eyes went to the key. For a few seconds she said nothing.

“You sent me to the desk for the book,” she said.

“And I suppose you had time to take an impression of the key?”

“You may suppose what you please.”

Lestrade turned to you. “I can search the shop with Mr. Wilson’s permission. There is no certainty of finding anything.”

Miss Vale took a step towards her stool. “Mr. Wilson, I have my sewing to finish. If it is not delivered tomorrow, I shall lose that work too.”

Wilson looked from her to you. His hand rested on the cash-book.

You took out his statement of payment and laid it beside Pike’s letter. “Search, Mr. Lestrade. I have paid for that note, and I want it.”

Miss Vale caught up the black bundle, but did not carry it away. She stood holding it against her waist, the string cutting into the cloth.

“You need not pull the shop to pieces,” she said. “I took it.”

Wilson sat down abruptly. Lestrade remained where he was.

“Where is it?”

“Behind the lower shelf, by the roll of wrapping-paper. There is a loose board.”

Lestrade went to the shelves at the inner end of the shop. You held the lamp while he lifted out the roll of blue paper and passed his fingers behind it. A narrow strip of board came away in his hand. In the cavity were a folded paper and a small brass key.

He brought both to the counter. The paper bore your signature at the foot and the sum of eight pounds ten shillings above it. You knew the cramped letters, for you had written them under Pike’s eye.

Lestrade tried the brass key in the desk. The lock turned. He opened the lid, shut it again, and left the key in place.

“Why did you take the note?” he asked.

Miss Vale had set down her bundle. “I thought I could sell it. I had not sold it, nor spoken to anyone about buying it, when you found it was gone.”

Wilson drew the note towards him. “It was lodged with me as security for a loan to Pike. Varley’s payment redeemed it. I was to cancel it and give it to him.”

He took up his pen, ruled two heavy lines across your signature, and wrote “CANCELLED” between them. Beneath this he added the date and his own name. He blotted the ink, then handed the paper to you.

You folded it along the old crease and put it with his statement.

“My stablekeeper wanted to see it,” you said. “He will have it in the morning. He cannot keep the cab from me now.”

“Show him my statement as well,” said Wilson. “If he has any doubt, he may come to me.”

Miss Vale drew a chair to the end of the counter. Watson gave her paper and a pen, and she wrote for some minutes, pausing once to trim the nib. When she had finished, she handed the sheets to him.

“It is an account of what I did,” she said. “And of Mr. Pike’s visit.”

Watson read it, then looked at her. “May I read it aloud?”

She nodded.

“‘Mr. Wilson lent me his key on Saturday, and I took the impression in wax before returning it. This afternoon I filed a key to fit it. When Mr. Wilson went into the passage for coal, I opened the desk. The blue wrapper was sealed, but I could draw the note out at the side without breaking the seal. I shut the desk again and hid the note behind the shelf.’”

Lestrade examined the brass key. Its edge was rough where the file had passed over it.

Watson continued: “‘I put the filings and wax in a paper and dropped them into the coal-box. I meant to sell the note, but had found no purchaser when Mr. Varley came for it.’”

He turned the page.

“‘Mr. Pike came to the back door for his sister’s watch. Her name is Mrs. Eliza Finch. She had pawned it here, and he brought her ticket and the money to redeem it. I wrapped the watch in blue shop paper and gave it to him. He asked me not to speak of it, because his sister was ashamed that she had pawned it.’”

You thought of Pike denying that he had been near the shop.

“‘He said nothing of the note, and I did not tell him it was missing. He did not know.’”

Watson laid down the sheets. “We have the note where Miss Vale said it was, and the key which opens the desk. As to the watch, can any part of that be checked, Mr. Wilson?”

Wilson rose and fetched the pledge-book. He found an entry made some weeks before in his own hand: a silver watch pledged by Mrs. Eliza Finch. Beside it was a later entry of its redemption, with Pike’s name written by Miss Vale. From a drawer Wilson produced the surrendered ticket, bearing Mrs. Finch’s name and the number of the pledge.

“I saw Pike at the back door,” he said. “He had a blue paper parcel in his hand when he turned away. I did not see what was in it.”

“He told me after six that he had not been here,” you said.

Watson folded Miss Vale’s account. “The ticket and the entry support what she says about the watch. We have only her word for what Pike told her about his sister, and for what he knew of the note.”

Lestrade took up the cancelled paper’s brass companion and the sheets Miss Vale had written. “I shall keep these for the present.”

* * *

You showed the cancelled note and Wilson’s statement at the yard next morning, and took your cab out.

Dr. Watson kept a copy of Miss Vale’s account, with the facts that could be checked marked upon it.

Mr. Jabez Wilson had his desk key back, though he was obliged to mend the loose board behind the shelf.

Miss Hester Vale left the shop with her sewing; her written account remained with Lestrade.

Mr. Abel Pike had redeemed his sister’s watch, but the note bearing your signature was no longer at his disposal.

Lestrade carried away the duplicate key and the account for his inquiries.

Mrs. Eliza Finch had her watch again, wrapped in Wilson’s blue paper.

*Ending: solved (won). Confronted with Tom's evidence, Hester admits taking the note, and Lestrade recovers it from her hiding place.*

<details><summary>The plan's secrets (for vetting only; the reader never sees these)</summary>

- **Question:** Who stole Tom Varley's promissory note from Jabez Wilson's desk, and why?
- **Culprit:** Miss Hester Vale. **Motive:** Pike held Hester's sewing machine against her debt and meant to sell it on Tuesday unless she paid twelve pounds. She depended on sewing for part of her income and intended to sell Tom's note to raise the money. **Means:** Hester borrowed Wilson's desk key long enough to make a wax impression, ordered a duplicate from Finch, and opened and relocked the desk while Wilson was out.
- **Truth:** Pike had pledged Tom's promissory note to Wilson as security for a loan. Tom paid Wilson the final amount needed to redeem it, and Wilson put the note, wrapped in sealed blue paper, in his desk for cancellation. Hester removed it that afternoon and hid it, intending to sell it; she had not yet done so when the loss was discovered. Pike had visited Wilson's back door to retrieve his sister's pawned watch, wrapped in the same shop paper. He lied about the visit to conceal her embarrassment and did not know the note was missing.
- **Cast:** Dr. Watson (A doctor and acquaintance of Wilson, present when the loss is discovered., from the book); Mr. Jabez Wilson (A pawnbroker holding the note for cancellation., from the book); Miss Hester Vale (Wilson's clerk, who also takes in sewing., invented); Mr. Abel Pike (A moneylender to whom Tom borrowed money., invented); Lestrade (A Scotland Yard detective available to hear an accusation., from the book); Mrs. Eliza Finch (A key-cutter in the City., invented)
- **Clues:** In the alley coal-box lay a twist of paper bearing Hester Vale's distinctive V-and-dot booking mark, among fresh brass filings. → culprit / Beside the filings was a lump of wax bearing the unmistakable wards of Wilson's desk key. → means / Outside Pike's office hung a notice offering Hester Vale's sewing machine for sale on Tuesday unless twelve pounds was paid before nine. → motive / A crumpled scrap of Wilson's blue wrapping-paper, stamped with his seal, protruded from Pike's overcoat pocket. → false-suspect / Finch's order book recorded a desk key cut that afternoon from a wax impression for "H. Vale"; the impression remained attached to the entry. → means
- **Proof needed:** 2; **danger limit:** 3; **clues found:** key-wrapper, wax-impression; **danger reached:** 2

</details>
