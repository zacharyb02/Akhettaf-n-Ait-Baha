# Taxi n'Ait Baha

An arcade taxi game set in the real streets of Aït Baha: pick up **Clients**, drive them to their destination in time, earn money, and grow stronger across **Runs**.

## Language

### Progression

**Run**:
One playthrough, from the start until game over. **Damage** carries over to the next run (a **Part** at 100 % comes back at 90 %).
_Avoid_: Game, life, session

**Score**:
The money earned during a single **Run** (every **Run** starts with no cash).
_Avoid_: Best, high score (the best score is just the highest **Score**)

**Bank**:
One of five places in the city, and the money kept there across **Runs**. During a **Run** the player stops at any of them with an empty taxi to deposit some or all of the cash in hand; cash not deposited is lost when the **Run** ends. At the end of each **Run** the balance earns 5 % interest (rounded down). It is spent only in a **Garage**, after the cash in hand; it is never withdrawn.
_Avoid_: Wallet, savings

**Upgrade**:
A permanent improvement to the taxi or its equipment, bought in a **Garage** during a **Run** with the cash in hand then the **Bank**, and kept across **Runs**.
_Avoid_: Perk, power-up

**Garage**:
One of seven places in the city where the player repairs **Damage** and buys **Upgrades**, paid with the cash in hand first, then the **Bank** for the rest.
_Avoid_: Shop, workshop

### Rides

**Client**:
A person waiting on the map to be driven somewhere. Waits with a patience ring and walks away if not picked up in time (90 s, shiny 45 s).
_Avoid_: Passenger (once aboard, still a Client), customer

**Ride**:
The trip carrying one **Client** from pickup to drop-off.
_Avoid_: Course, trip, fare (a fare is money, not the trip)

**Tier**:
The difficulty of a **Ride** (green, yellow, red or shiny), shown by the **Client**'s color. A harder Tier gives less time and a bigger **Fare**. The odds stay the same for the whole **Run**: green, yellow and red are equally common, shiny is rare (1 %). A shiny Client is drawn in animated rainbow colors and pays the most, plus **Stars**.
_Avoid_: Level, difficulty of the run

**Fare**:
The money paid for a completed **Ride**, before the **Tip**.
_Avoid_: Price, reward

**Tip**:
Extra money on top of the **Fare**, larger the faster the **Ride** is completed.
_Avoid_: Bonus

**Carpool**:
Carrying more than one **Client** at the same time. Rewarded with a bigger **Fare**, more time for the others, and **Stars**.
_Avoid_: Multi-ride, combo

**Group**:
Several **Clients** waiting together at one spot, shown as one icon on the map, offered only when the taxi can **Carpool**.
_Avoid_: Party, batch

**Stars**:
A currency kept across **Runs**, earned by **Carpooling** and by dropping off a shiny **Client**, needed to unlock the top **Upgrades**.
_Avoid_: Reputation, XP

### Taxi state

**Damage**:
Wear on a **Part** caused by hitting buildings or cars. Too much ends the **Run**.
_Avoid_: Health, HP

**Part**:
A section of the taxi that takes **Damage** separately: Engine, Steering and Brakes each degrade driving in their own way; Body is visual only (dents and smoke).
_Avoid_: Component, module

**Vehicle**:
What the player drives (tuk-tuk, petit taxi, grand taxi, ...). Bought in a **Garage** and kept forever; each keeps its own **Damage**, **Upgrades** are shared.
_Avoid_: Car (traffic cars are not Vehicles), taxi when the type matters

**Horn**:
Free from the start; clears cars and pedestrians ahead. The Klaxon fou **Upgrade** makes it stronger: for 2.5 s, everything around the taxi gets out of its predicted path.
_Avoid_: Honk (as a noun), klaxon (except the Upgrade name)

**Near miss**:
Passing close to a car or pedestrian at speed without touching it; adds to the **Tip**.
