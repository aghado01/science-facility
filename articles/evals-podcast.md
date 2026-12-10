Chapter 1: Introduction to Hamel and Shreya
0:000 secondsTo build great AI products, you need to be really good at building evals. It's the highest ROI activity you can engage in. This process is a lot of fun.
0:077 secondsEveryone that does this immediately gets addicted to it when you're building an AI application. You just learn a lot.
0:1212 secondsWhat's cool about this is you don't need to do this many, many times. For most products, you do this process once and then you build on it. The goal is not to do evals perfectly.
0:2020 secondsIt's to actionably improve your product.
0:2323 secondsI did not realize how much controversy and drama there is around eval. There's a lot of people with very strong opinions. People have been burned by evals in the past. People have done
0:3131 secondsevals badly, then they didn't trust it anymore and then they're like, "Oh, I'm anti- evals." What are a couple of the most common misconceptions people have with EVEL?
0:3939 secondsThe top one is we live in the age of AI.
0:4141 secondsCan't the AI just eval it? But it doesn't work. A term that you used in your post that I love is this idea of a benevolent dictator. When you're doing
0:4949 secondsthis open coding, a lot of teams get bogged down in having a committee do this. For a lot of situations, that's wholly unnecessary. You don't want to
0:5858 secondsmake this process so expensive that you can't do it. You can appoint one person whose taste that you trust. It should be the person with domain expertise.
1:051 minute, 5 secondsOftentimes it is the product manager.
1:091 minute, 9 secondsToday my guests are Hamill Hussein and Shrea Shankar. One of the most trending topics on this podcast over the past year has been the rise of evals. Both
1:191 minute, 19 secondsthe chief product officers of Anthropic and OpenAI shared that eval are becoming the most important new skill for product
1:261 minute, 26 secondsbuilders. And since then, this has been a recurring theme across many of the top AI builders I've had on. 2 years ago, I had never heard the term evals. Now,
1:341 minute, 34 secondsit's coming up constantly. When was the last time that a new skill emerged that product builders had to get good at to be successful? Hamill and Shrea have
1:421 minute, 42 secondsplayed a major role in shifting evals from being an obscure mysterious subject to one of the most necessary skills for AI product builders. They teach the
1:511 minute, 51 secondsdefinitive online course on evals, which happens to be the number one course on Maven. They've now taught over 2,000 PMs
1:581 minute, 58 secondsand engineers across 500 companies, including large swats of the open AI and anthropic teams along with every other
2:062 minutes, 6 secondsmajor AI lab. In this conversation, we do a lot of show versus tell. We walk through the process of developing an
2:132 minutes, 13 secondseffective eval, explain what the heck evals are and what they look like, address many of the major misconceptions with eval, give you the first few steps
2:212 minutes, 21 secondsyou can take to start building evals for your product, and also share just a ton of best practices that Hamill and Trey have developed over the past few years.
2:282 minutes, 28 secondsThis episode is the deepest yet most understandable primer you will find on the world of evals and honestly got me
2:362 minutes, 36 secondsexcited to write evals. Even though I have nothing to write eels for, I think you'll feel the same way as you watch this. If this conversation gets you excited, definitely check out Hamill and
2:442 minutes, 44 secondsShreas's course on Maven. We'll link to it in the show notes. If you use the code Lenny's List when you purchase the course, you'll get 35% off the price of
2:522 minutes, 52 secondsthe course. With that, I bring you Hamill Hussein and Shrea Shankar. This episode is brought to you by Finn, the
3:003 minutesnumber one AI agent for customer service. If your customer support tickets are piling up, then you need Finn. Finn is the highest performing AI
3:083 minutes, 8 secondsagent on the market with a 65% average resolution rate. Finn resolves even the most complex customer queries. No other
3:153 minutes, 15 secondsAI agent performs better. In head-to-head bake offs with competitors, Finn wins every time. Yes, switching to a new tool can be scary, but Finn works
3:243 minutes, 24 secondson any help desk with no migration needed, which means you don't have to overhaul your current system or deal with delays in service for your customers. And Finn is trusted by over
3:323 minutes, 32 seconds5,000 customer service leaders and top AI companies like Anthropic and Synthesia. And because Finn is powered by the Finn AI engine, which is a
3:413 minutes, 41 secondscontinuously improving system that allows you to analyze, train, test, and deploy with ease. Finn can continuously improve your results, too. So, if you're
3:483 minutes, 48 secondsready to transform your customer service and scale your support, give Finn a try for only 99 cents per resolution. Plus, Finn comes with a 90-day money back
3:573 minutes, 57 secondsguarantee. Find out how Finn can work for your team at f.ai. ai/lenny. That's finn.ai/lenny.
4:054 minutes, 5 secondsThis episode is brought to you by Doutt.
4:084 minutes, 8 secondsDesign teams today are expected to move fast, but also to get it right. That's where Dout comes in. Dcout is the all-in-one research platform built for
4:174 minutes, 17 secondsmodern product and design teams. Whether you're running usability tests, interviews, surveys, or in the wild fieldwork, Dout makes it easy to connect
4:254 minutes, 25 secondswith real users and get real insights fast. You can even test your Figma prototypes directly inside the platform.
4:324 minutes, 32 secondsNo juggling tools, no chasing ghost participants. And with the industry's most trusted panel, plus AI powered
4:394 minutes, 39 secondsanalysis, your team gets clarity and confidence to build better without slowing down. So if you're ready to streamline your research, speed of
4:464 minutes, 46 secondsdecisions, and design with impact, head to dscout.com to learn more. That's dscout.com.
4:544 minutes, 54 secondsThe answers you need to move confidently.
Chapter 2: What are evals?
5:005 minutesHammel and Shrea, thank you so much for being here and welcome to the podcast. Thank you for having us. Yeah, super excited.
5:075 minutes, 7 secondsI'm even more excited. Okay, so a couple years ago, I had never heard the term evals. Now it's one of the most trending
5:155 minutes, 15 secondstopics on my podcast essentially that to build great AI products, you need to be really good at building evals. Uh, also turns out some of the fastest growing
5:235 minutes, 23 secondscompanies in the world are basically building and selling and creating evals for AI labs. I just had the CF Merkore on the podcast. So, there's something
5:325 minutes, 32 secondsreally big happening here. Uh, I want to use this conversation to basically help people understand the space deeply. But
5:405 minutes, 40 secondslet's start with the basics. Just what what the heck are EVALs? For folks that have no idea what we're talking about, give us just a quick understanding of what an eval is. And let's start with
5:485 minutes, 48 secondswith Haml. Sure. Evals is a way to systematically measure and improve an AI application. And it really doesn't have
5:565 minutes, 56 secondsto be scary or unapproachable at all. It really is at its core data analytics on
6:046 minutes, 4 secondsyour LLM application in a systematic way of looking at that data and where
6:126 minutes, 12 secondsnecessary creating metrics around things so you can measure what's happening and then so you can iterate and do
6:206 minutes, 20 secondsexperiments and improve. So that's a that's a really good broad way of thinking about it. If you go one level deeper just to give people a very even more concrete way of imagining and
6:286 minutes, 28 secondsvisualizing what we're talking about even if you have a example to show it would be even better. What's a what's an even deeper way of understanding what an eval is? Let's say you have a real
6:386 minutes, 38 secondsestate assistant you know application and it's it's not working the way you want. it's not
6:456 minutes, 45 secondswriting emails to customers the way you want or it's not uh you know calling the right tools
6:536 minutes, 53 secondsor any number of errors and before evals you would be left with
7:007 minutesguessing you would maybe fix a prompt and hope that you're not breaking anything else with that prompt and you
7:097 minutes, 9 secondsmight rely on vibe checks which is totally fine and vibe checks are good and you should do vibe checks initially, but it can become very
7:177 minutes, 17 secondsunmanageable very fast because as your application grows, it's really hard to rely on vibe checks. You just feel lost.
7:267 minutes, 26 secondsAnd so eval help you create metrics that you can use to measure how
7:347 minutes, 34 secondsyour application is doing and kind of give you a way to improve your your application with confidence that you
7:417 minutes, 41 secondshave a feedback signal in which to iterate against. So just to make it very real. So imagining this uh real estate agent maybe they're helping you book a
7:507 minutes, 50 secondslisting or go see an open house. The idea here is you have this agent talking to people. It's answering questions, pointing them to things. As a builder of
7:577 minutes, 57 secondsthat agent, how do you know if it's giving them good advice, good answers?
8:018 minutes, 1 secondIs it telling them things that are completely wrong? So, the idea of eval essentially is to build a set of tests that tell you is how often are is this
8:108 minutes, 10 secondsagent doing something wrong that you don't want it to do? And there's a bunch of ways wrong you could define wrong. It could be uh just making up stuff. It could be uh just answering in a really
8:198 minutes, 19 secondsstrange way. Uh the way I think about eval and tell me if this is wrong just simply is like unit tests for for code
8:268 minutes, 26 secondsand then you're smiling. You're like no you idiot. Oh that's not what I was thinking.
8:318 minutes, 31 secondsOkay. Okay. Tell me tell me how does that feel as a metaphor?
8:358 minutes, 35 secondsSo okay I like what you said first which is we had a very broad definition. Evals is a big spectrum of ways to measure
8:438 minutes, 43 secondsapplication quality. Now unit tests are one way of doing this. Maybe there are some non-negotiable functionalities that
8:508 minutes, 50 secondsyou want your AI assistant to have and unit tests are going to be able to check that. Now maybe you also because these
8:588 minutes, 58 secondsAI assistants are doing such open-ended tasks, you kind of also want to measure how good are they at very vague or
9:059 minutes, 5 secondsambiguous things like responding to new types of user requests or you know figuring out if there's new distributions of data like new users are
9:139 minutes, 13 secondscoming and using your real estate agent that you didn't even know would use your product and then all of a sudden you think like oh there's a different way
9:219 minutes, 21 secondsyou want to kind of accommodate this new group of people. So eval could also be you know a way of looking at your data regularly to find these new cohorts of
9:309 minutes, 30 secondspeople. Evals could also be like metrics that you know you just want to track over time like you want to track people
9:399 minutes, 39 secondssaying yes thumbs up I liked your message. Um you want to very very basic things that are not necessarily AI related but can go back into this
9:479 minutes, 47 secondsflywheel of improving your product. So I would say on the end on overall right unit tests are a very small part of that very big puzzle.
Chapter 3: Demo: Examining real traces from a property management AI assistant
9:569 minutes, 56 secondsAwesome. You guys actually brought an example of inval just to show us exactly what the hell we're talking about. We're talking in these big ideas. So how about let's pull one up and show people here's here's what an eval is.
10:0610 minutes, 6 secondsYeah. Let me just set the stage for it a little bit. So to echo what Shrea said, it's really important that we don't
10:1410 minutes, 14 secondsthink of evals as just tests. It's a common trap that a lot of people fall into because they jump straight to the
10:2110 minutes, 21 secondstest like let me write some tests and usually that's not what you want to do.
10:2610 minutes, 26 secondsYou should start with some kind of data analysis to ground what you should even test. And that's a little bit different
10:3210 minutes, 32 secondsthan software engineering where you have a lot more expectations of how the system is going
10:4010 minutes, 40 secondsto work. With LLMs, it's a lot more surface area. It's very stochastic. So, we kind of have a different flavor here.
10:4710 minutes, 47 secondsAnd so, the example I'm going to show you today, it's actually a real estate example. It's a different kind of real estate example. It's uh from a company
10:5510 minutes, 55 secondscalled Nurture Boss. I can share my screen to show you their website just to help you understand this uh use case a little bit. So, let me share my screen.
11:0511 minutes, 5 secondsSo, this is a company that I worked with. It's called Nurture Boss and it is a AI assistant for property managers who
11:1211 minutes, 12 secondsare managing apartments. And it helps with various tasks such as inbound leads, customer service, booking
11:2111 minutes, 21 secondsappointments, so on and so forth, like all the different sort of operations you might be doing as a property manager. It
11:2811 minutes, 28 secondshelps you with that. And so, you know, you can see kind of what they do. It's a very good example because it has a lot
11:3611 minutes, 36 secondsof the complexities of a modern AI application. So there's lots of different channels that you can interact
11:4411 minutes, 44 secondsthrough the AI with like chat, text, voice, but also there's tool calls, lots of tool calls for like
11:5211 minutes, 52 secondsbooking appointments, getting uh information about availability, so on and so forth. There's also rag retrieval,
12:0112 minutes, 1 secondgetting information about customers and properties and things like that. So it's pretty fullyfledged in terms of an AI
12:0912 minutes, 9 secondsapplication and so they have been really generous with me and uh allowing me to use their data as
12:1812 minutes, 18 secondsa teaching example and so we have anonymized it but what I'm going to walk through today is okay let's create let's
12:2712 minutes, 27 secondsdo the first part of how we would start to build evals for nurture boss like why
12:3412 minutes, 34 secondsWould we even want to do that? So let's go through the very beginning stage what we call error analysis
12:4212 minutes, 42 secondswhich is let's look at the data of their application and first start with what's going wrong.
12:5112 minutes, 51 secondsSo I'm going to jump to that next and I'm going to open an observability tool and you can use whatever you want here.
13:0013 minutesI just happen to have this data loaded in a tool called brain trust but you can
13:0713 minutes, 7 secondsload it in anything you know it's not we don't have a favorite tool or anything in the blog post that we wrote with you uh we
13:1613 minutes, 16 secondshad the same example but in Phoenix Arise um and I think Aman on your blog post use Phoenix Arise as well and
13:2313 minutes, 23 secondsthere's also Langmith so these are kind of like different tools that you can use so what you see here on the screen. This
13:3213 minutes, 32 secondsis logs from the application and
13:3913 minutes, 39 secondslet me just show you how it looks. So what you see here is and let me make it full screen. So this is one particular
13:4713 minutes, 47 secondsinteraction that a customer had with the nurture boss application.
13:5313 minutes, 53 secondsAnd what it is, it's a detailed log of everything that happened. So it's it's a it's called a trace and it's just an
14:0014 minutesengineering term for logs of a sequence of events. It's been a the concept of a trace has been around for a really long time but it's especially really
14:0914 minutes, 9 secondsimportant when it comes to AI applications. So we have all the different components and pieces and information that the AI needs to do its
14:1714 minutes, 17 secondsjob and we are logged all of it and we're looking at a view of that and so you see here a system prompt. The
14:2614 minutes, 26 secondsassistant prompt says you are an AI assistant working as a leasing team member at retreat at Acme Apartments.
14:3314 minutes, 33 secondsRemember I said this is anonymized. So that's why the name is Acme Apartments.
14:3814 minutes, 38 secondsYour primary role is to respond to text messages from both residents and perspective uh both current residents and prospective residents. Your goal is
14:4614 minutes, 46 secondsto provide accurate helpful information yada yada yada. And then there's a lot of detail around guidelines of how we want this thing to behave.
14:5614 minutes, 56 secondsIs this their actual system prompt by the way for this company? It is. Yes. It's a real system prompt.
15:0115 minutes, 1 secondThat's amazing because that's really it's rare you see actual company products system prompt. That's like their crown jewels a lot of times. So this is actually very cool on its own.
15:0815 minutes, 8 secondsYeah. Yeah. It's really cool. And you know you see all these different sort of features that they want to
15:1615 minutes, 16 secondsor different use cases. So things about tour scheduling, handling applications, guidance on how to talk to different
15:2415 minutes, 24 secondspersonas, so on and so forth. And you can see the user just kind of jumps in here. It says asks, okay, do you have a
15:3315 minutes, 33 secondsone-bedroom with study available? I saw it on virtual tours. And then you can see that the LM
15:4015 minutes, 40 secondscalls some tools. It calls this get individual's information tool and it pulls back that person's information and
15:5015 minutes, 50 secondsthen it gets the community's availability.
15:5415 minutes, 54 secondsSo it's, you know, it's querying a database with the availability for that apartment complex. And then finally, the
16:0316 minutes, 3 secondsAI responds, hey, we we have several one-bedroom apartments available, but none specifically listed with a study. Here are a few options.
16:1216 minutes, 12 secondsUh, and then it says, "Can you let me know when one with a study is available?" And then it says, "I currently don't have specific information on the
16:2016 minutes, 20 secondsavailability of a one-bedroom apartment." User says, "Thank you." And the AI says, "You're welcome. If you have any more
16:2816 minutes, 28 secondsquestions, feel free to reach out." Now, this is an example of a trace, and this is we're looking at one specific data point.
16:4216 minutes, 42 secondsAnd so one thing that's really important to do when you're doing data analysis of your LLM application is to look at data.
Chapter 4: Writing notes on errors
16:5116 minutes, 51 secondsNow you might wonder there's a lot of these logs.
16:5616 minutes, 56 secondsIt's kind of messy. There's a lot of things going on here. How in the hell are you supposed to look at this data? Do you want to just drown in this data?
17:0517 minutes, 5 secondsHow do you even analyze this data? So it turns out there is a way to do it that is completely manageable and it's not something that we invented.
17:1417 minutes, 14 secondsIt's been around in machine learning and data science for a really long time and it's called error analysis. And what you
17:2117 minutes, 21 secondsdo is the first step in conquering data like this is just to write notes. Okay?
17:2917 minutes, 29 secondsSo, you got to put your product hat on, which is why we're talking to you because product people have to be in the
17:3617 minutes, 36 secondsroom. Um, and they have to be involved in sort of doing this. You know, usually a developer is not suited to do this,
17:4517 minutes, 45 secondsespecially if it's not a coding application.
17:4617 minutes, 46 secondsAnd I'm just to mirror back why I think you're saying that is because this is the user experience of your product.
17:5117 minutes, 51 secondsPeople talking to this agent is the entire product essentially. And so it makes sense for the product person to be involved, super involved in this. Yeah.
17:5917 minutes, 59 secondsSo let's let's reflect on this conversation. Okay. A user asked about availability.
18:0818 minutes, 8 secondsThe AI said, "Oh, we don't really have that. Have a nice day." Now, for a product that is helping you
18:1718 minutes, 17 secondswith lead management, is that good? Like, do you feel
18:2618 minutes, 26 secondslike this is the way we want it to to go? Not ideal.
18:3218 minutes, 32 secondsYes. Not ideal. And I'm glad you said that. A lot of people would say, "Oh, it's great. Like the AI did the right thing. It said we don't it looked it
18:4018 minutes, 40 secondssaid we didn't have available and it's not available." But with your product hat on, you know, that's not correct.
18:4618 minutes, 46 secondsAnd so what you would do is you would just write a quick note here. You would say okay um you know you might pop in
18:5418 minutes, 54 secondshere let me just and you can write a note so every observability application has ability to write notes and you
19:0219 minutes, 2 secondswouldn't try to figure out if something is wrong in this applica you know in this case it's kind of not doing the right thing. Um but you just write a
19:1019 minutes, 10 secondsquick note um should you know should have handed off to a human
19:1919 minutes, 19 secondsand as we watch this happening it's like you mentioned this and you'll explain more you're doing this this feels very ma manual and unscalable but uh as you
19:2619 minutes, 26 secondssaid this is just one step of the process and there's a system to this and it's just the first part and you don't have to do it for all of your data you can you sample your data
19:3519 minutes, 35 secondsand just take a look and it's surprising amazing how much you learn when you do this. Everyone that does this
19:4319 minutes, 43 secondsimmediately gets addicted to it and they say, "This is the greatest thing that you can do when you're building an AI application." You just learn a lot.
19:5119 minutes, 51 secondsYou're like, "Hm, this is not how I want it to to work." Okay. And so, um, that's just an example. So, you write this note and then we can go on to the next trace.
20:0220 minutes, 2 secondsSo, this is the next trace. I just pushed a hot key on my keyboard. Let me go back to uh looking at it.
20:0920 minutes, 9 secondsAnd these tools make it easy to go through a bunch and add these notes quickly.
20:1320 minutes, 13 secondsYes. And so this is another one. Similar system prompt. We don't need to go through all of it. Again, we'll just jump right into the user question. Okay.
20:2220 minutes, 22 secondsI've been texting you all day. Maybe it's is funny. Um um
20:3120 minutes, 31 secondsand uh the user says please okay yeah this one is you this one is just like an
20:3920 minutes, 39 secondserror in the application where you know um this is a text message application and so
20:4820 minutes, 48 secondsyou know it's a tech the sorry the channel through which the customer is communicating is through text message and it's just getting like really garbled And you can see here that it
20:5720 minutes, 57 secondskind of doesn't make sense, you know, like the words are being cut off like in the meantime and then the system doesn't know how to
21:0621 minutes, 6 secondsrespond because you know how people text message, they like write short phrases, they you know split split their sentence across four or five different turns. So
21:1421 minutes, 14 secondsin this case you do with something like that.
21:1621 minutes, 16 secondsYeah. So this is a this is a different kind of error.
21:1921 minutes, 19 secondsThis is more of hey we're not handling this interaction correctly. This is more of a technical problem.
21:2621 minutes, 26 secondsum rather than hey the AI is not doing exactly what we want. So we would write down too like it's amazing you're catching that too here otherwise you'd have no idea this was happening.
21:3521 minutes, 35 secondsYeah you might not know this is happening right and so you would just say okay um you would write a note like oh
21:4321 minutes, 43 secondsconversation flow is janky because of text message and I like yeah
21:5121 minutes, 51 secondsI like that I like that you're using the word janky. shows you just how informal this can be at this stage. Yeah, it's supposed to be chill like just don't
21:5821 minutes, 58 secondsoverthink it. And there's some there's a way to do this. So the question always comes up, how do you
22:0622 minutes, 6 secondsdo this? Do you look at do you try to find all the different problems in this trace? What what do you write a note
22:1322 minutes, 13 secondsabout? And the answer is just write down the first thing that you see that's wrong, the most upstream error. Don't
22:2022 minutes, 20 secondsworry about all the errors. just capture the most the first thing that you see that's wrong and stop and move on.
22:2822 minutes, 28 secondsAnd you can get really good at this. The first two or three can be very painful, but you know, it doesn't we can, you know, do a bunch of them really fast.
22:3822 minutes, 38 secondsSo, here's another one. And um let's skip the system prompt again. And the user asks, "Hey, I'm looking for a two
22:4622 minutes, 46 secondsto threebedroom with either one or two bats. Do you provide virtual tours?
22:5222 minutes, 52 secondsand a bunch of tools are called and it says, "Hi Sarah, currently we have three bedroomedroom, two and a half bathroom apartment available for $2,175.
23:0423 minutes, 4 secondsUm, unfortunately we don't have any two-bedroom options at the moment. We do offer virtual tool tours. You can schedule a tour blah blah blah. It just
23:1123 minutes, 11 secondsso happens that there is no virtual tour, right? So um you know it is
23:1823 minutes, 18 secondshallucinating something that doesn't exist and you would you kind of have to bring your context as an engineer or even your product content and say hey
23:2623 minutes, 26 secondsthis is kind of weird like you know we shouldn't be telling person about virtual tour when it's not offered. So you would say okay uh you know offered
23:3623 minutes, 36 secondsvirtual tour and you just you know you just write the note.
23:4323 minutes, 43 secondsSo you can see there's a diversity of different kinds of errors that we're seeing and we're actually learning a lot about your application um in a very short amount of time.
Chapter 5: Why LLMs can’t replace humans in the initial error analysis
23:5423 minutes, 54 secondsOne common question that we get from people at this stage is okay I understand what's going on. Can I ask an LLM to do this process for me?
24:0424 minutes, 4 secondsGreat question. And I loved Hammel's most recent example because what we usually find when we try to ask an LLM
24:1124 minutes, 11 secondsto do this error analysis is it just says the trace looks good because it doesn't have the context needed to understand whether something might be
24:1924 minutes, 19 secondsyou know bad product smell or you know not for example the hallucination about scheduling the tour right I can
24:2824 minutes, 28 secondsguarantee you I would bet money on this if I put that into chat GBT and asked is there an error it would say no did a great But Hamill had the context of knowing,
24:3724 minutes, 37 secondsoh, we don't actually have this virtual tour functionality, right? So, I think in these cases, it's so important to make sure you are manually doing this
24:4424 minutes, 44 secondsyourself. Um, and we'll talk a we can talk a little bit more about when to use LLMs in the process later, but like number one pitfall right here is people
24:5224 minutes, 52 secondsare like, let me automate this with an LLM.
24:5524 minutes, 55 secondsDo you think they'll we'll get to a place where where an agent can do this?
24:5824 minutes, 58 secondsOh, no, no, no. Sorry. There are parts of error analysis that an LLM is suited for which we can talk about later in this podcast
25:0625 minutes, 6 secondsbut right now in this stage of free form note takingaking is not the place for an LLM.
25:1225 minutes, 12 secondsAnd this is something you call open coding this. Yes, absolutely.
Chapter 6: The concept of a “benevolent dictator” in the eval process
25:1625 minutes, 16 secondsUh another uh term that you used in your post that I love and that's fits into this step is this idea of a benevolent
25:2325 minutes, 23 secondsdictator. Maybe just talk about what that is and maybe Sha cover that.
25:2725 minutes, 27 secondsYeah. So Hamill actually came up with this term. Okay, maybe Ham will cover the answer.
25:3325 minutes, 33 secondsNo problem. And we'll actually show the LM automation in this example because we're going to take this example. We're going to go all the way through. Amazing.
25:4125 minutes, 41 secondsAnd so and so um benevolent dictator is just a catchy term for the fact that
25:4925 minutes, 49 secondswhen you're doing this open coding, a lot of teams get bogged down in having a committee do this. And for a lot of
25:5725 minutes, 57 secondssituations that's wholly unnecessary like you know people get really uncomfortable
26:0326 minutes, 3 secondswith okay you know we want everybody on board we want everybody involved so on and so forth. You need to cut through
26:1126 minutes, 11 secondsthe noise. Um in a lot of organizations if you look really deeply especially small mediumsiz companies there's really
26:1926 minutes, 19 secondslike you can appoint one person whose taste that you trust. Um, and you can you can do this with a small number of
26:2626 minutes, 26 secondspeople and often one person. And that's it's really important to make this tractable. You don't want to make this process so expensive that you can't do
26:3526 minutes, 35 secondsit. You're going to lose out. So that's the idea behind benevolent dictator is, hey, you need to simplify this across as many dimensions as you can.
26:4526 minutes, 45 secondsAnother thing that we'll talk about later is when you goes to building an LLM as a judge, you need a binary score.
26:5126 minutes, 51 secondsYou don't want to think about is this like a one, two, three, four, five, like assign a score to it. You can't. That's going to slow it down. Just to make sure
27:0027 minutesthis benevolent dictator point is is really clear. Basically, this is the person that does this note-taking and ideally they're the expert on the stuff.
27:0727 minutes, 7 secondsSo, if it's law stuff, maybe there's like a legal person that owns this. It could be a product manager. Give us advice on who this person should be.
27:1627 minutes, 16 secondsYeah, it should be the person with domain expertise. So in this case you know it would be the person who
27:2327 minutes, 23 secondsunderstands the business of leasing apartment leasing and has context to understand if this makes sense. It's
27:3127 minutes, 31 secondsit's always the domain expert like you said okay for legal it would be a law person for mental health it would be the mental health expert whether that's like a psychiatrist or you know someone else.
27:4127 minutes, 41 secondsCool. Um oftentimes it is the product manager.
27:4427 minutes, 44 secondsCool. So the advice here, pick that person. May not feel so super fair that they're the one in charge and they're the dictator, but they're benevolent. It's going to go be okay.
27:5227 minutes, 52 secondsYeah, it's going to be okay. You're just trying to It's not perfection. You're just trying to make progress and
27:5927 minutes, 59 secondsin get signal quickly so you have an idea of what to work on because it can become infinitely expensive if you're not careful.
Chapter 7: Theoretical saturation: when to stop
28:0728 minutes, 7 secondsYeah. Okay, cool. Let's go back to your examples. Yeah, no problem. So this is another example where we have
28:1528 minutes, 15 secondssomeone saying, "Okay, do you have any specials?" And the assistant or the AI responds,
28:2528 minutes, 25 seconds"Hey, we have a 5% military discount." User responds, "Can you," and it switches a subject, can you tell me how
28:3128 minutes, 31 secondsmany floors there are? Do you have any onebedrooms available or one bedrooms on the first floor? And the AI responds,
28:4028 minutes, 40 seconds"Yeah, okay. We have several one-bedroom apartments available." And then the user wants to confirm any of those on the first floor. And how much are the
28:4728 minutes, 47 secondsonebedrooms? And then also is is a current resident. So it's they're also asking, I need a maintenance request.
28:5428 minutes, 54 secondsThis is actually pretty like you could see the messiness of the real world in here. And the assistant just calls a tool that says transfer call,
29:0329 minutes, 3 secondsbut it doesn't say anything. It just abruptly does transfer call.
29:0929 minutes, 9 secondsSo it's pretty jank I would say like it's just not you know another jank another kind of jank a different kind of jank. So you don't want to when you
29:1729 minutes, 17 secondswrite the open note you don't want to say jank because what we want to do is we want to understand what and when we look at the notes later on we want to understand like what happened. So you
29:2429 minutes, 24 secondsjust want to say um you know did not confirm call transfer with uh with user.
29:3529 minutes, 35 secondsIt doesn't have to be perfect. You just have to have a general idea of what's going on. Cool.
29:3929 minutes, 39 secondsSo okay. So let's say we do and we Treya and I we recommend doing at least a hundred of these. The question is always
29:4729 minutes, 47 secondslike how many of this do you do? And so there's not a magic number. we say 100 is because we know that as soon as you
29:5629 minutes, 56 secondsstart doing this once you do 20 of these you will automatically find it so useful
30:0430 minutes, 4 secondsthat you will continue doing it. So we just say 100 to mentally unblock you so
30:1030 minutes, 10 secondsit's not intimidating like don't worry you're only going to do 100 and there is a a term for that of so so
30:2030 minutes, 20 secondsthe right answer is keep looking at traces until you feel like you're not learning anything new
30:2930 minutes, 29 secondsshould talk about yeah so there's actually a term in data analysis and quant qualitative analysis called theoretical saturation
30:3730 minutes, 37 secondsSo what this means is when you do all of these processes of looking at your data when do you stop? It's when you are
30:4630 minutes, 46 secondssaturating or you're not uncovering any new types of notes, new types of concepts or nothing that will like
30:5430 minutes, 54 secondsmaterially change the next part of your process. Um, and this kind of takes a little bit of intuition to develop. So
31:0131 minutes, 1 secondtypically people don't really know when they've reached theoretical saturation yet. That's totally fine. When you do two or three examples or rounds of this,
31:0931 minutes, 9 secondslike you will develop the intuition. A lot of people realize like, oh, okay, like I only need to do 40. I only need to do 60. Actually, I only need to do
31:1831 minutes, 18 secondslike 15. I don't know. Like depends on the application and develops like how depends on how savvy you are with error analysis. For sure.
31:2531 minutes, 25 secondsAnd your point about you probably want to you're going to want to do a bunch. I imagine it's because you're just like, oh, I'm discovering all these problems. I got to see what else is going on here.
31:3331 minutes, 33 secondsExactly. And I promise at some point you're like not going to discover new types of problems.
Chapter 8: Using axial codes to help categorize and synthesize error notes
31:3931 minutes, 39 secondsYeah. Awesome. So let's say you did a 100 of these. What's the next step?
31:4231 minutes, 42 secondsYeah. Okay. So you did 100 of these. Now you have all these notes. So this is where you can start using AI to help
31:5031 minutes, 50 secondsyou. Um you So the part where you looked at this data is important. Like we discussed, you don't want to automate
31:5731 minutes, 57 secondsthis part too much. Humans will still have jobs. This is a takeaway here. That's great.
32:0232 minutes, 2 secondsYes. Just reviewing traces. At least there's one job left for now.
32:0532 minutes, 5 secondsYeah. So, yeah, exactly. Um, and so, okay, you have all these notes.
32:1232 minutes, 12 secondsNow, to turn this into something useful, you can do basic counting. So, basic
32:2032 minutes, 20 secondscounting is the most powerful analytical technique in data science uh because it's so simple and it's kind of
32:2732 minutes, 27 secondsundervalued um in many cases. And so, it's very approachable for people. And so the first thing you want you want to do is
32:3432 minutes, 34 secondstake these notes and you can categorize them with an LLM. And so there's a lot of different ways to do that. Right
32:4132 minutes, 41 secondsbefore this podcast, I took three different uh coding agents or you know uh AI tools
32:5132 minutes, 51 secondsand had it categorize these notes. So one is okay, I uploaded into a cloud project. I uploaded a CSV of these notes
33:0033 minutesand I just exported them directly from this interface. Um, there's a lot of different ways to do this, but I'm I'm
33:0633 minutes, 6 secondsshowing you the simple stupid way, the most basic way of doing things.
33:1333 minutes, 13 secondsAnd so I dumped the CSV in here and I said, "Please analyze the following CSV file. There's and I told it there's a
33:2133 minutes, 21 secondsmetadata field that has a note in it." But what I said is I used the word open codes. I said, "Hey, I have different
33:2833 minutes, 28 secondsopen codes and that's a term of art. That's um LMS know what open codes are and they know
33:3633 minutes, 36 secondswhat axial codes are because it is a it is a concept that's been around for a really long time. So those words help me
33:4433 minutes, 44 secondsshortcut like what I'm trying to do." That's awesome. And the end of the end of the prompt is telling it to create axial codes.
33:5033 minutes, 50 secondsYes, creating a codes. So what it does is so maybe it's worth talking about what are axial codes or like what's the point
33:5833 minutes, 58 secondshere right you have a mess of open codes right and you don't have 100 distinct problems actually mo many of them are
34:0534 minutes, 5 secondsrepeats but because you phrased them differently right and in that you shouldn't have tried to create your taxonomy of failures as you're open
34:1334 minutes, 13 secondscoding you just want to get down what's wrong and then organize okay what's the most common failure mode so the purpose
34:2034 minutes, 20 secondsaxial code basically is just a failure mode. It's like the label or category.
34:2534 minutes, 25 secondsAnd what our goal is is to get to this clusters of failure modes and figure out what is the most prevalent. So then you can go and run and attack that problem.
34:3634 minutes, 36 secondsThat is really helpful. Basically, you're just synthesizing all these categories and themes.
34:4034 minutes, 40 secondsSuper cool. And we'll uh include this prompt in our show notes for folks so they don't have to like sit there and screenshot it and try to type it out themselves.
34:4834 minutes, 48 secondsYeah, great idea.
34:5134 minutes, 51 secondsUm, and so Claude, you know, went ahead and analyzed the CSV file, decided how to parse it, blah, blah, blah. We don't
34:5834 minutes, 58 secondsneed to worry about all that stuff. But it came up with a bunch of axial codes.
35:0235 minutes, 2 secondsBasically, axial codes are categories like Shrea said. So one is okay capability limitations, misrepresentation,
35:1035 minutes, 10 secondspro processing, protocol violations, human handoff issues, communication quality.
35:1635 minutes, 16 secondsIt created these categories. Now, do I like all the categories? Not really. I like some of them. It's a good first
35:2435 minutes, 24 secondslike stab at it. I would probably rename it a little bit because some of them are a bit too generic. Like what is capability limitations? That's a little
35:3235 minutes, 32 secondsbit too broad. That's not actionable. I want to get like a little bit more actionable with it so that if I do decide it's a problem, I know what to do with it. But we'll discuss that in a
35:4135 minutes, 41 secondslittle bit. Um, so you can do this like with anything. And this is the dumbest way to do it, but dumb sometimes is a good way to get started. So,
35:4935 minutes, 49 secondsand and this is what LM are really good at, taking a bunch of information and synthesizing.
35:5335 minutes, 53 secondsAbsolutely. Synthesizing for us to make sense of, right? Note that, you know, it's not telling us, it's not automatically proposing fixes or anything. That's our job.
36:0136 minutes, 1 secondBut, you know, now we can wade through this mess of open codes a lot easier.
36:0536 minutes, 5 secondsAnother thing that's interesting here in this prompt to generate the axial codes is you can be very detailed if you want,
36:1136 minutes, 11 secondsright? You can say I want each axial code to actually be you know some actionable failure mode and maybe the
36:2036 minutes, 20 secondsLLM will understand that and propose it or I want you to group these open codes by you know what stage of the user story
36:2936 minutes, 29 secondsthat it's in. So this is where you can you know be creative or do what's best for you as a product manager or engineer
36:3636 minutes, 36 secondsworking on this and that will help you do the improvement later.
36:3936 minutes, 39 secondsOkay. So there's no definitive prompt of here's the one way to do it. You're saying there's you can iterate, see what works for you. Absolutely.
36:4636 minutes, 46 secondsIt's interesting the tools don't want to do this or or do they try and they just don't do a great job?
36:5036 minutes, 50 secondsNo, I don't think they do it. We've been screaming from the rooftops, please, please do this. I do think it's a little bit hard, right? Like part of this whole
36:5836 minutes, 58 secondsum experience with the EVOS course Hamill and I are teaching are like a lot of people don't actually know this.
37:0337 minutes, 3 secondsSo maybe it's that people don't know this and they don't know how to build tools for it. Um, and hopefully we can demystify some of this magic.
37:1337 minutes, 13 secondsAnd just to double click on this point, like this is not a thing everyone does or knows. This is something you two developed based on your experience doing
37:2037 minutes, 20 secondsdata analysis and data science at at other companies.
37:2337 minutes, 23 secondsWell, I want to caveat. We didn't invent error analysis. We don't actually want to invent things. That's a bad that's bad signal. If somebody is coming to you
37:3137 minutes, 31 secondswith a way to do something that's like entirely new and not grounded in hundreds of years of theory and literature then you should I don't know
37:4037 minutes, 40 secondsbe a little bit wary of that. But what we tried to do was distill okay what are the new tools and techniques that you need to know make sense of the LLM error
37:5037 minutes, 50 secondsanalysis and then we created a curriculum or structured way of doing this. So this is all very tailored to LLMs, but you know the terms open
37:5837 minutes, 58 secondscoding, axial coding are grounded in um social science.
38:0438 minutes, 4 secondsAmazing. Okay. Like what's funny about you guys doing this is I just want to go do this somewhere. I don't have I don't have an AI product to do this on, but it's just like oh this would be so fun.
38:1238 minutes, 12 secondsJust sit there and find all the problems I'm running into and categorize them and then try to fix them. Delightful. I love that.
38:1938 minutes, 19 secondsHaml pulled up a video. What do you got going on here?
38:2138 minutes, 21 secondsYeah. So I pulled up a video just to drive home Shrea's point like we are not inventing anything. So what you see on the screen here is Andrew Ang one of the
38:3038 minutes, 30 secondsfamous machine learning uh researchers in the world who have taught a lot of people frankly machine learning and um you can see this is a 8-year-old video.
38:4238 minutes, 42 secondsSo and he's talking about error analysis and so this is a technique that's been used to analyze stochastic systems for
38:5038 minutes, 50 secondsages. Um, and it's some it's something that you're just using the same machine learning ideas and principles is bringing them in into here because again, these are stochcastic systems.
39:0039 minutesAwesome. Well, one thing we're working on getting Andrew in the podcast. We're chatting. So, that'll be really fun. Uh, two, I love that my other my podcast episode just came out today is in your
39:0939 minutes, 9 secondsfeed there, and it's standing out really well in that feed. So, I'm really happy about that thumbnail.
39:1339 minutes, 13 secondsVery nice. Yeah, the recommendation algorithm is Yes. Here we go. I hope you click on that. Don't don't screw my algorithm.
39:2139 minutes, 21 secondsOkay, cool. So, we've done some synthesis. What's I know we're not going to go through the entire step. This is like you have a whole course that takes many days to learn this whole process.
39:2939 minutes, 29 secondsWhat else do you want to share about how to go about this process?
39:3139 minutes, 31 secondsOkay, so you can you can do this through anything and you know I've used the same thing works just fine in chat GPT. The same exact prompt. You can see it it
39:3939 minutes, 39 secondsmade axial codes. I really like using Julius AI. Um it's one of my favorite tools. Julius is a is a kind of his
39:4739 minutes, 47 secondsthird party tool but uses notebooks. I personally like Jupyter notebooks a lot and so it's more of a data science thing
39:5439 minutes, 54 secondsbut a lot of product managers are kind of learning notebooks nowadays and it's kind of cool it's like a fun playground where you can like write code and look
40:0240 minutes, 2 secondsat data but we don't have to go deeply into that just wanted to mention you can use a lot you know AI is really good at this so let's go to the fun part here we
40:1240 minutes, 12 secondsgo so now we have all the a we have these axial codes so the first thing I like to do I have these open codes right
40:2340 minutes, 23 secondsand I have the axial codes that let's say you know the like that we assigned from
40:3040 minutes, 30 secondsthe cloud project or the chat GPT and so what I do is I collect them first and I take a look like does these axial codes
40:3840 minutes, 38 secondsmake sense and I look at the correspondence between the different axial codes and the open codes and I and I go through an exercise and I say hm do
40:4740 minutes, 47 secondsI like these these codes like can I make them better? Can I refine them? Can I make them more specific? Um you know
40:5540 minutes, 55 secondsinstead of like being generic I make them very specific in actionable. So you see the ones that I came up with here are tour scheduling rescheduling issues
41:0441 minutes, 4 secondshuman handoff or transfer issue formatting error with an output conversational flow. We saw the conversational flow issue with the text messages.
41:1441 minutes, 14 secondsuh making follow-up promises not kept and and so basically what I can do what you can do now is like you have these
41:2441 minutes, 24 secondsaxial codes and um so I just collect them into a list. So this is an Excel formula just
41:3141 minutes, 31 secondscollect these codes into a list. So now we have a commaepparated list of these codes. And then what you can simply do is you could take your notes that you
41:3941 minutes, 39 secondshave those open codes and you can tell an AI and this is using Gemini and AI just for simplicity. This is like the
41:4841 minutes, 48 secondsyou know again we're trying to keep it simple categorize uh the following note into one of the following categories. That's way this
41:5641 minutes, 56 secondsfor folks watching there's like I like all these different prompts and formulas you're showing. This is like the Google Sheets AI AI prompt.
42:0542 minutes, 5 secondsYeah.
42:0742 minutes, 7 secondsAnd so basically what you can do is you can then have you can categorize your faces into one of the buckets
42:1542 minutes, 15 secondsand that's what we have here. We have categorized all those problems that we encountered into one of these things.
42:2242 minutes, 22 secondsAnd this is automatic which is very exciting. I mean the AI is doing it. So this also drives home the point that your open codes have to be detailed,
42:3042 minutes, 30 secondsright? You can't just say janky because if the AI is reading janky, it's not going to be able to categorize it. Even a human wouldn't, right? It would have to go and remember why you said janky.
42:4142 minutes, 41 secondsSo it's important to be, you know, somewhat detailed in your open code.
42:4542 minutes, 45 secondsOkay. So avoid the word janky is a good rule of thumb or other words. Okay. I was being funny.
42:5242 minutes, 52 secondsYeah. Okay. What are some of those other words just to that come that people often use that you think are not good?
42:5742 minutes, 57 secondsI don't think it's specific words. I think it's just people are not detailed enough in the open code. So it's hard to do the categorization.
43:0443 minutes, 4 secondsGreat. And by the way, the reason you have to map them back is because say clott JPT gave you suggestions and you changed them and iterated on them. So it
43:1243 minutes, 12 secondsdoesn't you can't just go back and say cool what are in each bucket. Yeah. Yeah.
43:1743 minutes, 17 secondsGreat. That's a really good question actually. It's good to iterate and think on about it a little bit like do I like these open codes? Do these actually make
43:2543 minutes, 25 secondssense to me? Just like anything that AI does, it's really good to kind of put yourself in the middle just in the loop. Still space.
43:3343 minutes, 33 secondsYes. Great. Yeah.
43:3443 minutes, 34 secondsOne of the things that I like to do in this step if I'm trying to use AI to do this labeling is also have a new
43:4043 minutes, 40 secondscategory called none of the above. So an AI can actually say none of the above in the axial code and that informs me, okay, my axial codes are not complete.
43:5243 minutes, 52 secondsLike let's go look at those open codes.
43:5443 minutes, 54 secondsLet's figure out what some new categories are or figure out how to reword my other axial codes.
44:0044 minutesAwesome. And what's cool about this is you don't need to do this many many times. Like no, for most products, you do this process once and then you build on it, I imagine, and you just tweak it over time.
44:0944 minutes, 9 secondsAbsolutely. And it gets so fast. Like people people do this like once a week and you can do all of this in like 30 minutes and like suddenly your product
44:1744 minutes, 17 secondsis like so much better than if you were never aware of any of these problems.
44:2244 minutes, 22 secondsYeah. It's absurd to feel like you don't you wouldn't know this is happening like watching this happening. I'm like how could you not do this to your product?
44:2944 minutes, 29 secondsA lot of people have no idea. Most people Yeah.
44:3244 minutes, 32 secondsYeah. We we'll talk about that. There's a whole debate around this stuff that we want to talk about. Uh okay cool. So you have this you have the sheet. What comes next?
Chapter 9: The results
44:4044 minutes, 40 secondsOkay. So here's the big unveil. This is the magic moment right now.
44:4544 minutes, 45 secondsSo we have all these codes we that you know we applied the ones that we like on
44:5144 minutes, 51 secondsour traces. Now you can do the tada. You can count them. So here's a pivot table
44:5944 minutes, 59 secondsand we just can do pivot table on those and we can count how many times those different things occurred. So what do we find? found on this on these like traces
45:0845 minutes, 8 secondsthat we categorized, we found 17 conversational flow issues. And I really like pivot tables because you can do cool things. You can like double click
45:1745 minutes, 17 secondson these. You can say, "Oh, okay. Let me let me take a look at those." But that's going into an aside about pivot tables,
45:2445 minutes, 24 secondshow cool they are. But um um you know now we have just a nice rough cut of
45:3345 minutes, 33 secondswhat are our problems and now we have gone from chaos to some kind of thinking around oh you know what these are my
45:4245 minutes, 42 secondsbiggest problems I need to fix conversational issues you know maybe these human handoff issues it's not
45:4945 minutes, 49 secondsnecessarily the count is the most important thing you know that might be something that's just really bad and you want to fix that. But okay, now you have
45:5845 minutes, 58 secondssome way of looking at your problem and now you can think about whether you need evals
46:0446 minutes, 4 secondsuh for for some of these. So you know with the you know there might be some of these
Chapter 10: Building an LLM-as-judge to evaluate specific failure modes
46:1246 minutes, 12 secondsthings that might be just dumb engineering errors that you don't need to write an eval for
46:1946 minutes, 19 secondsbecause it's very obvious on how to fix them.
46:2346 minutes, 23 secondsum maybe the formatting error with output. Maybe you just forgot to tell the LLM how you want it to be formatted and like you didn't even say that in the
46:3146 minutes, 31 secondsprompt. So like just go ahead and fix the prompt maybe, you know, and we can decide like okay, do you want an uh do
46:3946 minutes, 39 secondsyou want to write an email for that? You might be you might still want to write an email for that because you might be able to test that with just code. You
46:4646 minutes, 46 secondscould just test the string. Does it have the right formatting potentially without running an LLM? So, there's a
46:5446 minutes, 54 secondscostbenefit trade-off to eval. You don't want to get carried away with it. Um, but you want to start, you want to
47:0247 minutes, 2 secondsusually ground yourself in your actual errors. You don't want to skip this step.
47:0847 minutes, 8 secondsAnd so, the reason I'm kind of spending so much time on this is like this is where people get lost. they go straight into eval like let me let me just write
47:1647 minutes, 16 secondssome tests and that is where things go off the rails. Um so let's let's okay so
47:2447 minutes, 24 secondslet's say we want to tackle one of these things.
47:2847 minutes, 28 secondsSo for example uh let's say we want to tackle this human handoff issue and
47:3547 minutes, 35 secondswe're like hm I'm not really sure how to fix this. like that's a kind of subjective sort of judgment call on, you
47:4447 minutes, 44 secondsknow, should we be handing off to a human and I don't know immediately how to fix it. It's not super obvious, per
47:5147 minutes, 51 secondsse. Yeah, I can like change my prompt, but I'm not like sure. I'm not 100% sure. Well, that might be sort of an
47:5947 minutes, 59 secondsinteresting um thing for an LLM as a judge, for example. So, there's different kinds of evals. One is
48:0648 minutes, 6 secondscodebased which you should try to do if you can because they're cheaper. You don't have
48:1348 minutes, 13 secondsto, you know, LM as a judge is something it's like a meta eval. You have to eval that eval to make sure the LM that's
48:2048 minutes, 20 secondsjudging is doing the right thing, which we'll talk about in a second.
48:2548 minutes, 25 secondsSo, okay, LM as a judge, that's one thing. Okay, how do you build an LM as a judge? Before we get into that actually just to make sure people know exactly
Chapter 11: The difference between code-based evals and LLM-as-judge
48:3448 minutes, 34 secondswhat you're describing there these two types of evals. One is you said it's code based one is LLM as judge. Maybe Shrea just help us understand what that
48:4248 minutes, 42 secondswhat a codebased eval even is. It's just like it's like essentially a unit test. Is that a simple way to think about it?
48:4648 minutes, 46 secondsMaybe eval is not the right term here but think like automated evaluator. So when we find these failure modes, one of the things we want is like, okay, can we
48:5448 minutes, 54 secondsnow like go check the prevalence of that failure mode in an automated way without me manually labeling and doing all the coding and the grouping and I want to
49:0349 minutes, 3 secondsrun it on thousands and thousands of traces. I want to run it every week.
49:0749 minutes, 7 secondsThat is okay. You should probably build an an automated evaluator to check for that failure mode. Now when we're saying codebased versus llm based, we're saying
49:1649 minutes, 16 secondsokay so maybe I could write like a python function or a piece of code to check whether that failure mode is present in a trace or not. And that's
49:2449 minutes, 24 secondspossible to do for certain things like you know checking the output is JSON um or you know checking that it's markdown
49:3149 minutes, 31 secondsor checking that it's short like these are all things you can capture in code or you can approximately capture in code. uh when we're talking about LLM
49:3949 minutes, 39 secondsjudge here, we're saying that this is a complex failure mode and we don't know how to evaluate in an automated way. So
49:4649 minutes, 46 secondsmaybe we will try to use an LLM to evaluate this very very narrow specific failure mode of handoffs.
49:5649 minutes, 56 secondsSo just to try to mirror back how you're describing, you want to test what your say agent or AI product is doing. You ask it a question, it gets back with
50:0450 minutes, 4 secondssomething. One way to test if it's giving you the right answer is if it's consistently doing the same thing that you could write a code to te to tell you
50:1350 minutes, 13 secondsthis is true or false. For example, will it ever say there's a virtual tour? So you could ask it is do you provide virtual tours?
50:2050 minutes, 20 secondsIt says yes or no and then you could write code to tell you if it's correct based on that specific answer. But if you're asking about something more
50:2950 minutes, 29 secondscomplicated and it's not binary, you almost need like in a in a one world you need a human to tell you this is correct. The solution to avoid humans
50:3750 minutes, 37 secondshaving to review all this every time automatically is LLM's replacing human judgment and you call it LLM as judge.
50:4450 minutes, 44 secondsThe LM is being the judge if this is correct or not.
50:4750 minutes, 47 secondsAbsolutely. You nailed it. Um, so people always think like, oh, like this is at least as hard as my problem of creating
50:5450 minutes, 54 secondsthe original agent and it's not because you're asking the judge to do one thing, evaluate one failure mode. So the scope of the
51:0451 minutes, 4 secondsproblem is very small and the output of this LLM judge is like pass or fail. So
51:1151 minutes, 11 secondsit is a very very tightly scoped thing that LLM judges are very capable of doing very reliably and the goal here is just to have a
51:1951 minutes, 19 secondssuite of tests that run before you ship to production that tell you things are going the way you want them to the way your agent is interacting. Beautiful
51:2851 minutes, 28 secondsthing about LLM judge is you can use them in unit test or CI sure but you could also use it online for monitoring
51:3651 minutes, 36 secondsright like I can sample like thousand traces every day run my LLM judge real production traces and see what the
51:4451 minutes, 44 secondsfailure rate is there this is not a unit test right but still now we get like an extremely specific measure of application quality
51:5351 minutes, 53 secondscool that's a really great point because a lot of people disse for being this like not real life thing. It's a thing that you test before it's actually in the real world and
52:0052 minuteswhat's actually happening in the real world. You're saying you could actually you should actually do exactly that.
52:0452 minutes, 4 secondsTest your real thing running in production and it's like a daily hourly sort of thing you could be running. Totally.
Chapter 12: Example: LLM-as-judge
52:1052 minutes, 10 secondsAwesome. Okay. Uh Hamill's got a a example of an actual LM is Judge Eval here. So let's take a look.
52:1652 minutes, 16 secondsI love how Shrea really teed it up um for me. So thank you so much. So what we have is a LM as a judge prompt for this
52:2552 minutes, 25 secondsone specific failure. Like Shrea said, you would want to do one specific failure and you want to make it binary
52:3352 minutes, 33 secondsbecause we want to simplify things. We don't want hey like score this on a rating of one to five like how good is it? That's just mostly in most cases
52:4252 minutes, 42 secondsthat's a weasel way of like not making a decision. Like no, you need to make a decision. Is this good enough or not?
52:4852 minutes, 48 secondsYes or no? can be painful to think about what that is, but you should absolutely do it. Otherwise, this thing becomes very untractable. And then when you
52:5752 minutes, 57 secondsreport these metrics, no one knows what 3.2 versus 3.7 means.
53:0253 minutes, 2 secondsThis is Yeah, we see this all the time also. And even with like expert curated content on the internet where it's like, oh, here's your LLM judge evaluator
53:1153 minutes, 11 secondsprompt. Here's a one to seven scale. And I always think I always text Hamill like, "Oh no, like now we have to fight
53:1953 minutes, 19 secondsthe misinformation again because we know somebody's going to try it out and then come back to us and say, oh, I have 4.2 average." And we're going to be like,
53:2853 minutes, 28 seconds"Okay, it's wild how much drama there is in Eval's space. We're going to get to
53:3453 minutes, 34 secondsthat." Oh man. This episode is brought to you by Mercury. I've been banking with Mercury for years and honestly I
53:4253 minutes, 42 secondscan't imagine banking any other way at this point. I switched from Chase and holy moly what a difference. Sending wires, tracking spend, giving people on
53:5153 minutes, 51 secondsmy team access to move money around so freaking easy. Where most traditional banking websites and apps are clunky and hard to use, Mercury is meticulously
54:0054 minutesdesigned to be an intuitive and simple experience. And Mercury brings all the ways that you use money into a single product, including credit cards,
54:0854 minutes, 8 secondsinvoicing, bill pay, reimbursements for your teammates, and capital. Whether you're a funded tech startup looking for ways to pay contractors and earn yield
54:1754 minutes, 17 secondson your idle cash, or an agency that needs to invoice customers and keep them current, or an e-commerce brand that needs to stay on top of cash flow and
54:2554 minutes, 25 secondsexcess capital, Mercury can be tailored to help your business perform at its highest level. See what over 200,000 entrepreneurs love about Mercury. Visit
54:3454 minutes, 34 secondsmercury.com to apply online in 10 minutes. Mercury is a fintech, not a bank. Banking services provided through Mercury's FDIC insured partner banks.
54:4354 minutes, 43 secondsFor more details, check out the show notes. Okay, so this is your judge prompt. There's no one way to do it.
Chapter 13: Testing your LLM judge against human judgment
54:5054 minutes, 50 secondsIt's okay to use an LLM to help you create it, but again, put yourself in the loop. Don't just blindly accept what the LLM does. And in all of these cases,
54:5854 minutes, 58 secondsthat's what we did. Like with the axial codes, we kind of iterated on this. You can use an LLM to like help you create this prompt, but make sure you read it.
55:0655 minutes, 6 secondsMake sure you edit it, whatever. This is not necessarily the perfect prompt. This is just the stupid like very keeping it
55:1455 minutes, 14 secondsvery simple just to show you the idea is like, okay, for this handoff failure, um, you know, I said, okay, I want you
55:2155 minutes, 21 secondsto output true or false is binary. It's a binary judge. That's what we recommend. And then we then I just go through and say, okay, like when should
55:2955 minutes, 29 secondsyou be doing a handoff? And I just list them out like, okay, explicit human request ignored or looped.
55:3655 minutes, 36 secondsUh some policy mandated transfer, sensitive resident issues, tool data unavailability,
55:4455 minutes, 44 secondssame day walk-in or tour requests, you know, you need to talk to a human for that. So on and so forth, right? And so the idea is like now that I know that
55:5355 minutes, 53 secondsthis is a failure from my data, I'm interested in iterating on it because I know this is actually happening all the time. And
56:0156 minutes, 1 secondlike Sha said, like it would be nice to have a way not only to evaluate this on like the data I have, but also on
56:1056 minutes, 10 secondsproduction data just to get a sense of like well what scale is this happening?
56:1356 minutes, 13 secondsLet me find more traces. Let me have a you know a way to iterate on this. And so we can take this prompt and I'm going to use a spreadsheet again.
56:2256 minutes, 22 secondsSo the first step is okay when I'm doing this judge I wrote the prompt. Now a lot of people stop there and they say okay I
56:3056 minutes, 30 secondshave my judge prompt we're done good like let's just let's just ship it and let's uh the prompt says if the judge says it's wrong it's wrong. They just
56:3856 minutes, 38 secondslike accept it as the gospel be like okay the LM says it's wrong it's it must be wrong. Don't do that because that's
56:4556 minutes, 45 secondsthe fastest way that you can have evals that don't match what's going on. And when people lose trust in your evals,
56:5356 minutes, 53 secondsthey'll lose trust in you. So, it's really important that you don't do that.
56:5856 minutes, 58 secondsAnd so, one before you release your LM as a judge, you want to make sure it's aligned to the human. So how do you do that is you actually you have those
57:0757 minutes, 7 secondsaxial codes and you want to like measure your judge against the axial code and say like hey did does it agree with me?
57:1457 minutes, 14 secondsDoes my own judge does it agree with me?
57:1657 minutes, 16 secondsJust measure it. And so what we have here is okay I say assess this LLM trace. Again I'm using just spreadsheets
57:2457 minutes, 24 secondshere. Assess this LLM trace according to these rules. And and the rules are just the prompt that I just showed you.
57:3357 minutes, 33 secondsand I ask it okay is there a handoff error true or false.
57:4057 minutes, 40 secondsSo then this column let me just zoom in a bit. Column H I
57:4657 minutes, 46 secondshave okay did this error occur in column G is whether I thought the error occurred or not. You can see
57:5357 minutes, 53 secondsyou're going through it manually. You do that.
57:5557 minutes, 55 secondsYeah. Yeah. And which we already did. We we already went through it manually. So we don't it's not like we have to do it again because we kind of have that cheat code from the axial coding. We already did it.
58:0458 minutes, 4 secondsUm you might have to go through it again if you need more data and there's a lot of details to this on like how to do this correctly. Um you want to split
58:1258 minutes, 12 secondsyour data and do all these things so that you're not cheating but I just want to show you the concept
58:1958 minutes, 19 secondsand basically um what you can do is measure the agreement. Now, one thing you should know as a product
58:2658 minutes, 26 secondsmanager is a lot of people go straight to this like agreement. They say, "Okay,
58:3358 minutes, 33 secondsmy judge agrees with the human at some percentage of the time."
58:4058 minutes, 40 secondsNow, that sounds appealing, but it's a very dangerous metric to use because a
58:4858 minutes, 48 secondslot of times errors have um you know, they only happen on the on the long tail and they don't happen as frequently. So,
58:5658 minutes, 56 secondslike if you only have the error 10% of the time, then you can easily have 90% agreement
59:0359 minutes, 3 secondsby just having a judge say, uh, it passes all the time. Does that
59:1059 minutes, 10 secondsmake sense? So like 90% agreement might look good on paper but it might be misleading and that's rare. It's a rare. Yeah.
59:1759 minutes, 17 secondsSo you know as a product manager or someone even if you're not doing this calculation yourself if someone ever
59:2459 minutes, 24 secondsreports to you agreement you should immediately ask okay tell me more like you need you know you know need to look
59:3059 minutes, 30 secondsinto it to give you more intuition. Here is like a matrix okay of this specific judge in the Google sheet. And this is
59:3959 minutes, 39 secondsagain a pivot table just keeping it dumb and simple is okay on on the uh rows I have what did the human think what did I
59:4859 minutes, 48 secondsthink did it have an error true or false and then did my judge have an error true or false
59:5659 minutes, 56 secondsthe intuition here is exactly what Hamill said right you need to look at each type of error so when the human
1:00:031 hour, 3 secondssaid false but the judge said true or vice versa so those non-green diagonal here and if they're too large then go
1:00:121 hour, 12 secondsiterate on your prompt make it more clear to the LLM judge so that you can reduce that misalignment you want to get to a point where most you're going to
1:00:211 hour, 21 secondshave some misalignment that's okay we talk about in our course also how to code correct that misalignment but in
1:00:281 hour, 28 secondsthis stage if you're a product manager and the person who's building the LLM judge eval has not done this they're
1:00:371 hour, 37 secondssaying like oh it agrees these 75% of the time we're good. They don't like have this matrix and they haven't iterated to make sure that these two
1:00:451 hour, 45 secondstypes of errors have gone down to zero, then it's a bad smell. Go and ask them to go fix that.
Chapter 14: Why evals are the new PRDs for AI products
1:00:521 hour, 52 secondsAwesome. That's a really good tip is is what to look for when someone's doing this wrong. Yeah.
1:00:561 hour, 56 secondsActually, could you take us back to the LLM as judge prompt? I just want to highlight something really interesting here. I've had some guests on the
1:01:041 hour, 1 minute, 4 secondspodcast recently who've been saying eval are the new PRDS. And if you look at this, this is exactly what this is. Like product managers, product teams, right?
1:01:141 hour, 1 minute, 14 secondsHere's what the product should be.
1:01:151 hour, 1 minute, 15 secondsHere's all the requirements. Here's like the how it should work. They built the thing. And then they test it manually often. What's cool about this is this is exactly that same thing. And it's
1:01:241 hour, 1 minute, 24 secondsrunning constantly. It's telling you here's how this agent should respond in very specific ways. If it's this, this, this is, do that. If it's this, this is that, do that. And so it's exactly what
1:01:321 hour, 1 minute, 32 secondsI've been hearing again and again. You could see right here. This is like the purest sense of what a product requirements document should be is this
1:01:411 hour, 1 minute, 41 secondseval judge that's telling you exactly what it should be and it's automatic and running constantly.
1:01:451 hour, 1 minute, 45 secondsYeah, absolutely. And it's kind of derived from our own data. So of course it's a product manager's expectations.
1:01:511 hour, 1 minute, 51 secondsWhat I find a lot of people miss is they just put in what their expectations are before looking at their data. But as we look at our data, we uncover more
1:02:001 hour, 2 minutesexpectations that we couldn't have dreamed up in the first place. And that ends up going into this prompt. So that is interesting. So it's not so your
1:02:071 hour, 2 minutes, 7 secondsadvice is not skip straight to evals and LLM as judge prompts before you build the product. Still write traditional one
1:02:161 hour, 2 minutes, 16 secondspagers P prds to tell your team what we're doing, why we're doing it, what success looks like, but then at the end you could probably pull from that and
1:02:231 hour, 2 minutes, 23 secondseven improve that original PRD if you're evolving the product uh using this process.
1:02:271 hour, 2 minutes, 27 secondsI would go even further to say you're going to improve. It's going to change.
1:02:311 hour, 2 minutes, 31 secondsYou're never going to know what the failure modes are going to be upfront and you're always going to uncover new,
1:02:391 hour, 2 minutes, 39 secondsyou know, vibes that you think that your product should have, right? You don't really know what you want until you see it with these LLMs. So, you've got, you
1:02:481 hour, 2 minutes, 48 secondsgot to be kind of flexible, have to look at your data, have to PRDs are a great abstraction for thinking about this, but it's not the end all be all. It's going to change.
1:02:581 hour, 2 minutes, 58 secondsI love that. And Haml's pulling up some cool research report. What's this about?
1:03:031 hour, 3 minutes, 3 secondsOh, this is one of the coolest research reports you can possibly read if you want to know about evals. So, it was authored by someone named Shrea Shankar.
1:03:121 hour, 3 minutes, 12 secondsOh my god.
1:03:151 hour, 3 minutes, 15 secondsAnd her collaborators and so it's called who validates the validator.
1:03:191 hour, 3 minutes, 19 secondsThat is the best name for a research I've ever heard. That's so good. Thank you. So I I should let Treya talk about this.
1:03:261 hour, 3 minutes, 26 secondsI think the one of the most important things to pay attention in this paper are the criteria drift. Yeah. And what she found.
1:03:341 hour, 3 minutes, 34 secondsSo we did this super fun study when we were kind of doing user studies with people who were trying to write LLM
1:03:431 hour, 3 minutes, 43 secondsjudges or just validate their own LLM outputs. And we were this was I think
1:03:501 hour, 3 minutes, 50 secondsthis was before evals was like extremely popular I feel like on the internet.
1:03:551 hour, 3 minutes, 55 secondsThis was we did this project like late 2023 was when we started it. But then the thing that really was burning in my mind as a researcher is like why is this
1:04:031 hour, 4 minutes, 3 secondsproblem so hard? We've been having machine learning and AI for so long.
1:04:081 hour, 4 minutes, 8 secondsIt's not new. But suddenly this time around everything is really difficult.
1:04:131 hour, 4 minutes, 13 secondsSo we just did this user study with a bunch of developers and we realized okay what's new here is that you can't figure
1:04:211 hour, 4 minutes, 21 secondsout your rubrics up front. People's opinions of good and bad change as they review more outputs. They think of
1:04:291 hour, 4 minutes, 29 secondsfailure modes only after seeing 10 outputs they would never have dreamed of in the first place. And these are experts, right? These are people who
1:04:361 hour, 4 minutes, 36 secondshave built many LLM pipelines and now agents before and just you can't ever dream up everything in the first place.
1:04:441 hour, 4 minutes, 44 secondsUm, and I think that's so key in today's world of AI development.
1:04:501 hour, 4 minutes, 50 secondsOkay, that is a really good point. It's very much reinforcing what we were just talking about and that's why H will pull this up is just okay behind it.
1:04:581 hour, 4 minutes, 58 secondsYeah. Okay, great. You still got to do product the same way, but now you have this really powerful tool that make helps you make sure what you've built is correct. Uh it's not going to replace the PR process.
1:05:081 hour, 5 minutes, 8 secondsCool.
Chapter 15: How many evals you actually need
1:05:091 hour, 5 minutes, 9 secondsHow many evals of these? How many say I don't know Lanas judge prompts do you end up with usually say I don't know like I know obviously depends complexity of the product but what's like a number
1:05:171 hour, 5 minutes, 17 secondsin your experience for me like between four and seven oh that's it it's not that many because a lot of the
1:05:241 hour, 5 minutes, 24 secondsfailure modes as Haml said earlier can be fixed by just fixing your prompt you just didn't think to put it in your prompts and now you put it in your you
1:05:321 hour, 5 minutes, 32 secondsshouldn't do an eval like this for everything just the the pesky ones that um you've described your ideal behavior
1:05:401 hour, 5 minutes, 40 secondsin your agent prompt, but it's still failing.
1:05:431 hour, 5 minutes, 43 secondsGot it. So, say you found a problem, you fixed it. In traditional software development, you'd write a unit test to make sure it doesn't happen again. Is your insight here is don't even bother
1:05:511 hour, 5 minutes, 51 secondswriting an eval around that if it's just gone.
1:05:541 hour, 5 minutes, 54 secondsI think you can if you want to, but the whole game here is about prioritizing.
1:05:591 hour, 5 minutes, 59 secondsYou have finite resources and finite time. You can't write an eval for everything. So prioritize the ones that are the more pesky areas
1:06:071 hour, 6 minutes, 7 secondsand probably the ones that are most risky to your business if they say something like Mecca Hitler Grock and
1:06:141 hour, 6 minutes, 14 secondscool okay so that's that's very uh relieving that this because this is this prompt is like a lot of work to really think through all these details
1:06:211 hour, 6 minutes, 21 secondsbut it's a lot of one-time cost right now forever you can run this on your application right
1:06:281 hour, 6 minutes, 28 secondsand I want to say okay data analysis is super powerful is going to drive lots of improvements very quickly to your
1:06:371 hour, 6 minutes, 37 secondsapplication. We showed the most basic kind of data analysis which is counting which is accessible to everyone. You can get you know more sophisticated with the data analysis.
1:06:481 hour, 6 minutes, 48 secondsThere's lots of different ways to sample look at data.
1:06:521 hour, 6 minutes, 52 secondsWe kind of made it look easy in a sense, but there's a lot of skills here to do to it well. Um, you know, building an
1:07:021 hour, 7 minutes, 2 secondsintuition and a nose for how to sort through this data. For example, let's say I find conversational issues, this like conversational flow issues.
1:07:121 hour, 7 minutes, 12 secondsMaybe if I was trying to chase down this problem further, I would think about ways to find other conversational flows
1:07:211 hour, 7 minutes, 21 secondsflow issues that I didn't code. You know, I would maybe dig through the data in several ways. Um, and there's, you know, different ways to go about this.
1:07:311 hour, 7 minutes, 31 secondsIt kind of it's very similar, if not almost exactly similar as kind of traditional analytics techniques that
1:07:391 hour, 7 minutes, 39 secondsyou would do on any product. give us just a quick sense of what comes next and then let's talk about the debate around eval.
Chapter 16: What comes after evals
1:07:471 hour, 7 minutes, 47 secondsSo what comes next after you've built your LLM judge? Well, we find that people just try to use that everywhere they can. So they will put the LLM judge
1:07:561 hour, 7 minutes, 56 secondsin unit tests as you and they will know like oh here are some example traces where we saw that failure because we labeled it. Now we're going to make
1:08:031 hour, 8 minutes, 3 secondsthose part of unit tests and make sure that every time we push a change to our code these tests are going to pass. They also use it for online monitoring.
1:08:121 hour, 8 minutes, 12 secondsPeople are making dashboards on this and I think that's incredible. I think like the products that are doing this, right, they have a very sharp sense of how well
1:08:201 hour, 8 minutes, 20 secondstheir application is performing. Um, and people don't talk about it because this is their moat, right? So people are not going to go and share all of these
1:08:291 hour, 8 minutes, 29 secondsthings because makes sense, right? If you are an email writing assistant and you're doing this and you're doing it well, you don't want somebody else to go
1:08:361 hour, 8 minutes, 36 secondsand build an email writing assistant and then kind of get you out of business.
1:08:401 hour, 8 minutes, 40 secondsSo, I really want to stress the point that it's like try to use these artifacts that you're building wherever possible online repeatedly. Um, use them to drive improvements to your product.
1:08:511 hour, 8 minutes, 51 secondsOften times Haml and I will kind of will tell people how to do this up to this very point and it clicks for people and
1:08:591 hour, 8 minutes, 59 secondsthen they like never come back again. So either they have I don't know quit their jobs, they're not doing AI development
1:09:051 hour, 9 minutes, 5 secondsanymore or they know what to do from here on out. Um I think it's the latter
1:09:131 hour, 9 minutes, 13 secondsbut um I think it's very powerful. Like just watching you do this really opened my eyes to what this is and how
1:09:201 hour, 9 minutes, 20 secondssystematic the process is. I always imagine you just sit on a computer, okay, what are the things I need to make sure work correctly. And what you're
1:09:271 hour, 9 minutes, 27 secondsshowing us here is here's it's a very simple step by step based on real things that are happening in your product. How to catch them,
1:09:341 hour, 9 minutes, 34 secondsidentify them, prioritize them, and then absolutely catch them if they happen again and fix them.
1:09:381 hour, 9 minutes, 38 secondsYeah, it's it's not magic. Like anyone can do this. you're going to have to practice the skill like any new skill you have to practice but you can do it.
1:09:471 hour, 9 minutes, 47 secondsUm and I think what's very empowering now is that product managers are doing this and can do this and can really build very very profitable products with this skill set.
Chapter 17: The great evals debate
1:09:571 hour, 9 minutes, 57 secondsOkay, great segue to a debate that we kind of got pulled into that was happening on on X the other day. Uh I did not realize how much controversy and
1:10:061 hour, 10 minutes, 6 secondsdrama there is around eval. There's a lot of people with very strong opinions.
1:10:101 hour, 10 minutes, 10 secondsuh Sabat Shrea give us just a sense of the two sides of the debate around the importance and value of Ebells and then give us your perspective.
1:10:191 hour, 10 minutes, 19 secondsYeah. So all right I'll be a little bit placating and I say I think everyone is on the same side. I think the
1:10:271 hour, 10 minutes, 27 secondsmisconception is that people have very rigid definitions of what eval is. For example, they might think that eval is
1:10:341 hour, 10 minutes, 34 secondsjust unit tests or they might think that eval is just the data analysis part and no online monitoring or any no
1:10:431 hour, 10 minutes, 43 secondsmonitoring of product specific metrics like actually number of chats engaged in or whatnot. Um so I think everyone has a
1:10:511 hour, 10 minutes, 51 secondsdifferent mindset of evals going in. And the other thing I will say is that people have been burned by evals in the past. So I think people have done evals
1:10:591 hour, 10 minutes, 59 secondsbadly. One concrete example of this is they've tried to do an LLM judge, but it has not aligned with their expectations.
1:11:071 hour, 11 minutes, 7 secondsThey only uncovered this later on and then they didn't trust it anymore. And then they're like, "Oh, I'm anti-EVOS." And I 100% empathize with that because,
1:11:161 hour, 11 minutes, 16 secondsyou know, you should be anti- liker scale LLM judge. I absolutely agree with you. We are anti- that as well. So, a
1:11:241 hour, 11 minutes, 24 secondslot of the misconception stems from two things, right? like people having a narrow definition of evals and then people not doing it well and then
1:11:311 hour, 11 minutes, 31 secondsgetting burned and then wanting to avoid other people making that mistake and then unfortunately X or Twitter is like
1:11:391 hour, 11 minutes, 39 secondsa medium where you know people are misinterpreting what everybody is saying all the time and you just get all these strong opinions of like don't do eval
1:11:481 hour, 11 minutes, 48 secondsit's bad we tried it it doesn't work we're clawed code or you know whatever other famous product and we don't do
1:11:571 hour, 11 minutes, 57 secondsevals and there's just so much nuance behind all of it because because a lot of these applications are standing on the shoulders of evals coding agents is
1:12:061 hour, 12 minutes, 6 secondsa great example of that claude code right they are standing on the shoulders of claude base model not base but the the
1:12:141 hour, 12 minutes, 14 secondsfine-tuned claude models have been evaluated on many coding benchmarks can't can't argue against that
1:12:231 hour, 12 minutes, 23 secondsand just to double just to make clear exactly what you're talking about where one of the heads I think maybe the head engineer of cloud code went on a podcast and he's like oh we don't do evals we
1:12:311 hour, 12 minutes, 31 secondsjust vibe we just look at vibes and vibes meaning they just use it and feel if it's right or wrong and I think that kind of works so
1:12:391 hour, 12 minutes, 39 secondsthere's two things to that right one is they're standing on the shoulders of the evals that their colleagues are doing for coding of the cloud foundational model
1:12:471 hour, 12 minutes, 47 secondsabsolutely right we know that they report those numbers because we see the benchmarks we know who's doing well on those other thing is they are actually
1:12:551 hour, 12 minutes, 55 secondsprobably very systematic about the error analysis to some extent. I bet you that they are monitoring who is using Claude,
1:13:031 hour, 13 minutes, 3 secondshow many people are using Claude, how many chats are being created, how long these chats are. They're also probably monitoring in their internal team.
1:13:111 hour, 13 minutes, 11 secondsThey're dog fooding. Anytime something is off, they maybe have a queue or they send it to the person developing claude code and this person is implicitly doing
1:13:201 hour, 13 minutes, 20 secondssome form of hair error analysis that Hamill talked about. All of this is eval right there's no world in which they are
1:13:271 hour, 13 minutes, 27 secondsjust being like I made cloud code I'm never looking at anything um and unfortunately right when you don't think
1:13:351 hour, 13 minutes, 35 secondsabout that or talk about that I think that the community most of the community is beginners right or people who don't know about evals and want to learn about
1:13:431 hour, 13 minutes, 43 secondsit um and it sends the wrong message there now I don't know what cloud code is doing obviously um but I would be willing to bet money that they're doing
1:13:511 hour, 13 minutes, 51 secondssomething in the form of evals we'll also say that coding agents are fundamentally very different than other
1:13:581 hour, 13 minutes, 58 secondsAI products because the developer is the domain expert. So you can short circuit
1:14:051 hour, 14 minutes, 5 secondsa lot of things and also the developer is using it all day long. So there's a type of dog fooding and type of do
1:14:131 hour, 14 minutes, 13 secondsdomain expertise that is you know you can collapse the activities.
1:14:181 hour, 14 minutes, 18 secondsYou don't need as much data. you don't need as much feedback or exploration because you know so your eval process
1:14:291 hour, 14 minutes, 29 secondsyou know should look different because you're seeing the code like you see the code it's generating you can tell this is great this is terrible yeah yeah and so and so I think a lot of
1:14:381 hour, 14 minutes, 38 secondspeople had generalized coding agents because coding agents are the first AI product released into the wild and I
1:14:471 hour, 14 minutes, 47 secondsthink it's a mistake to try to generalize that at charge.
1:14:511 hour, 14 minutes, 51 secondsThe other thing is yeah, engineers have a dog fooding personality. There are plenty of applications where people are
1:14:581 hour, 14 minutes, 58 secondstrying to build AI in certain domains and and they don't have a dog fooding for like doctors for example are not out there trying to get all the most
1:15:061 hour, 15 minutes, 6 secondsincorrect advice from AI and be tolerant and receptive to that.
1:15:121 hour, 15 minutes, 12 secondsSo it's very important to keep I think these nuance things in mind. So what I'm hearing from you Shre is interestingly is that if you if humans on the team are
Chapter 18: Why dogfooding isn’t enough for most AI products
1:15:211 hour, 15 minutes, 21 secondsdoing very close uh data analysis, error analysis, dog fooding you like crazy and essentially they are the human evals and
1:15:311 hour, 15 minutes, 31 secondsyou're describing that as that's within the umbrella of eval. So you could do it that way if you're very if you have time and motivation to do that or you could set these things up to be automatic.
1:15:401 hour, 15 minutes, 40 secondsAbsolutely. And it's also about the skills, right? people who work at Anthropic are very very highly skilled.
1:15:481 hour, 15 minutes, 48 secondsUm they've been trained in data analysis or software engineering or AI and whatnot, right?
1:15:551 hour, 15 minutes, 55 secondsAnd you know, you can get there. Anyone can get there of course by like learning the concepts, but most people don't have that skill right now.
1:16:031 hour, 16 minutes, 3 secondsDo fooding is is a dangerous one only because a lot of people will say they're dog fooding. They're like, "Yeah, we dog
1:16:101 hour, 16 minutes, 10 secondsfooded." But are they really? And a lot of people aren't really dog fooding it
1:16:171 hour, 16 minutes, 17 secondsat that visceral level that you would need to to have to close that feedback loop. So that's the only caveat I would
1:16:241 hour, 16 minutes, 24 secondsadd. There's also this kind of feels like straw man argument of eval versus AB tests.
1:16:291 hour, 16 minutes, 29 secondsTalk about your thoughts there because that feels like a big part of this debate people are having like do you need eval if you have AB tests that are testing production level metrics. So AB
1:16:381 hour, 16 minutes, 38 secondstests are again another form of eval I imagine right like when you're doing an AB test right you have two different experimental conditions and then you
1:16:461 hour, 16 minutes, 46 secondshave a metric that quantifies the success of something and you're comparing the metric and again right an eval in our mind is systematic
1:16:541 hour, 16 minutes, 54 secondsmeasurement of quality some metric um you can't really do an AV test without the eval to compare um
1:17:031 hour, 17 minutes, 3 secondsso maybe maybe we just have a different weird take on it Yeah. Okay. So, what I'm hearing is like you consider AB test as part of the suite of evals that you
1:17:111 hour, 17 minutes, 11 secondsdo. I think when people think AB test, it's like we're changing something in the product. We're going to see if this improves some metric we care about. Is
1:17:191 hour, 17 minutes, 19 secondsthat is that enough? Why do we need to test every little feature? Like if it's impacting a metric we care about as a business, we have a bunch of AB tests that are just constantly running.
1:17:271 hour, 17 minutes, 27 secondsThis is now a great point. Um, so I think a lot of people prematurely do AB tests because you know they've never
1:17:351 hour, 17 minutes, 35 secondsdone any error analysis in the first place. They just have hypothetically come up with their product requirements and they like believe that you know we
1:17:441 hour, 17 minutes, 44 secondsshould test these things. Um, but it turns out right when you get into the data as Haml showed that like the errors that you're seeing are like not what you
1:17:511 hour, 17 minutes, 51 secondsthought the errors might be. They were these like weird handoff issues or like I don't know like the text message thing was strange. Um, so I would say that
1:18:001 hour, 18 minuteslike if you're going to do AB tests and they are powered by actual error analysis as we've shown today, then that's great. Go do it. Um, but if
1:18:091 hour, 18 minutes, 9 secondsyou're just going to do them, which we find that people try to do, just want to do them based on like what you hypothetically think is
1:18:171 hour, 18 minutes, 17 secondswhy is important, then I would encourage people to go and like rethink that and kind of ground your hypothesis.
Chapter 19: OpenAI’s Statsig acquisition
1:18:231 hour, 18 minutes, 23 secondsDo you have thoughts on what stats sig going to do at OpenAI? Is there anything there that's interesting? I'm just like that was a big deal a huge acquisition AB test company people are like oh AB
1:18:311 hour, 18 minutes, 31 secondstest the future uh thoughts you know just to add to the previous question a little bit is why is there this debate
1:18:401 hour, 18 minutes, 40 secondsAB testing versus evals I think fundamentally eval
1:18:471 hour, 18 minutes, 47 secondsis people are trying to wrap their head around what how to improve their applications and fundamentally um you need to do data
1:18:571 hour, 18 minutes, 57 secondsscience you data science is useful in products like looking at data doing data analytics there's many different suite
1:19:041 hour, 19 minutes, 4 secondsof tools and um you don't need to invent anything new sure you don't need like necessarily the whole breath of data science and it looks slightly different
1:19:121 hour, 19 minutes, 12 secondsjust slightly with LLMs um you know you might your tactics might be different and so really what it is is
1:19:201 hour, 19 minutes, 20 secondslike using analytic tools uh to understand your product Now people say the word eval is trying to kind of like
1:19:281 hour, 19 minutes, 28 secondscarve out this new thing and saying oh eval and in AB testing but if you zoom out it's it's the same data science as
1:19:371 hour, 19 minutes, 37 secondsbefore and I think that's what's causing the confusion is hey we need data science thinking and AI product just you know is helpful to have that thinking in
1:19:451 hour, 19 minutes, 45 secondsAI products like it is in any product uh is my take on that. So yeah, that's a really good take. Like I think just the word eval triggers people now.
1:19:531 hour, 19 minutes, 53 secondsAnd if you just call it we're just doing air analysis using doing data science to understand where our problem break our product breaks and just setting up tests to make sure we know that's boring. It sounds boring.
1:20:031 hour, 20 minutes, 3 secondsNo, no, no. We need a mysterious term like evals to to really get the momentum going. Your question about stats. Um I
1:20:111 hour, 20 minutes, 11 secondsthink it's very exciting to be honest. I don't know much about it because, you know, I just imagine that they're this company that many there's a tool that
1:20:191 hour, 20 minutes, 19 secondsmany people use and maybe it just so happened that OpenAI acquired them. I'm sure they've been using them in the past. Um, I'm sure OpenAI's competitors are using Stat Sig as well.
1:20:301 hour, 20 minutes, 30 secondsSo maybe there is something strategic in that acquisition. I have no idea. I don't know anything there. But I think those are really the bigger questions for me than you know is this
1:20:381 hour, 20 minutes, 38 secondsfundamentally changing AV testing or making evals more of a priority. I I think they've always been a priority. I think Open AAI has always been doing
1:20:471 hour, 20 minutes, 47 secondssome form of them and OpenAI has gone so far like historically speaking as to like go and look at all the Twitter
1:20:561 hour, 20 minutes, 56 secondssentiment and try to do some sort of retrospective on that and then tie that back to their products. Like they're certainly they're doing some amount of
1:21:041 hour, 21 minutes, 4 secondsevals before they ship their new foundation models, but they're going so much beyond and being like, "Okay, let's find all the tweets that are complaining about it, all the Reddit threads that
1:21:111 hour, 21 minutes, 11 secondsare complaining about it that go try to like figure out what's going on." So, it goes to show that like eval are very, very important. No one has really
1:21:191 hour, 21 minutes, 19 secondsfigured it out yet. People are using all the available sources signal that they can to improve their products. What I
1:21:261 hour, 21 minutes, 26 secondswill say is I'm really hopeful that it might shift the our creative focus
1:21:331 hour, 21 minutes, 33 secondswithin OpenAI. Hopefully up until now a lot of the big labs understandably
1:21:391 hour, 21 minutes, 39 secondsfocused on general benchmarks like MMLU score, human eval which are very
1:21:461 hour, 21 minutes, 46 secondsimportant for foundation models and you know those not very related to product specific evals like the ones we talked
1:21:541 hour, 21 minutes, 54 secondsabout today but like handoff and stuff like that like those you know they tend not to correlate.
1:22:001 hour, 22 minutesYeah, they don't correlate with math problem solving. Sorry to say.
1:22:051 hour, 22 minutes, 5 secondsExactly. And so um you know if you look at the eval products let's say the ones
1:22:131 hour, 22 minutes, 13 secondsup until recently that some of the big labs have they don't have error analysis. They have gener a suite of
1:22:191 hour, 22 minutes, 19 secondsgeneric tools cosign similarity hallucination score whatever and that doesn't work. It's a good first stab at
1:22:271 hour, 22 minutes, 27 secondsit. It's okay. you know, at least you're doing something getting people maybe it's like getting people to look at data, but uh eventually what we hope to
1:22:361 hour, 22 minutes, 36 secondssee is okay some a bit more data science thinking in this like eval process.
1:22:431 hour, 22 minutes, 43 secondsHopefully the tools we'll get to Haml and I should not be the only two people on the planet that are promoting like a structured way of thinking about application specific evals.
1:22:511 hour, 22 minutes, 51 secondsIt's like mindboggling to me. Why are we the only two people doing this? The whole world, what's wrong? Um, so I hope that, you
1:22:591 hour, 22 minutes, 59 secondsknow, we're not the only people and that more people catch on.
Chapter 20: The Claude Code controversy and the importance of context
1:23:031 hour, 23 minutes, 3 secondsWell, the fact that your course on Maven is the number one highest grossing course on Maven, clearly there's demand and interest and there's more people I
1:23:111 hour, 23 minutes, 11 secondsthink on your side. Interestingly, uh, just an example you've been sharing on Twitter that was I think is informative.
1:23:171 hour, 23 minutes, 17 secondsEveryone's been saying how Cloud Code doesn't care about eval. They're all about vibes and everyone's like what and they're the best coding agent out there.
1:23:251 hour, 23 minutes, 25 secondsSo clearly this is right. More recently, there's all this talk about codecs, open AI codecs being better and everyone's switching and they're so pro eels.
1:23:331 hour, 23 minutes, 33 secondsI know.
1:23:341 hour, 23 minutes, 34 secondsWhat? Yeah. So, gets me every time. The internet's so inconsistent.
1:23:401 hour, 23 minutes, 40 secondsMy favorite thing was um like yesterday, I believe like a couple of lab mates and I were out getting like dessert or
1:23:471 hour, 23 minutes, 47 secondssomething and somebody said like, "Oh, um do you like Codex or Claude better or whatever?" And the other person said,
1:23:541 hour, 23 minutes, 54 seconds"Oh, I like Claude." And then someone else said, "But the new version of Codeex is better." And then the first person said, "Oh, but the last I checked
1:24:021 hour, 24 minutes, 2 secondswas two days ago, so maybe my the thoughts maybe I'm not up to date." And I was like, "Oh my god, so true.
1:24:101 hour, 24 minutes, 10 secondsThis is the world we live in." Oh my god.
Chapter 21: Common misconceptions around evals
1:24:131 hour, 24 minutes, 13 secondsOkay. So, I want to ask about just top misconceptions people have with Evals and top tips and tricks for being successful. So, maybe just share one or
1:24:211 hour, 24 minutes, 21 secondstwo each of each. So let me just start with misconceptions and maybe I'll go to the Hamill first. Just what are a couple of the most common misconceptions people
1:24:291 hour, 24 minutes, 29 secondshave with Eval still. The top one is hey I can just buy a tool plug it in and it'll do the eval for you. Why do I have
1:24:381 hour, 24 minutes, 38 secondsto worry about this? We live in the age of AI. Can't the AI just eval it? That's the most common misconception. And
1:24:481 hour, 24 minutes, 48 secondspeople want that so much that people do sell it, but it doesn't work.
1:24:541 hour, 24 minutes, 54 secondsSo that's the first one. Shoot, we need humans still. Great. I think that's great news.
1:25:001 hour, 25 minutesThe second one that you know I see a lot is hey um just not looking at the data you
1:25:091 hour, 25 minutes, 9 secondsknow. So in my consulting people come to me with problems all the time and the first
1:25:161 hour, 25 minutes, 16 secondsthing I'll say is let's go look at your traces and you can see the kind of their eyes
1:25:241 hour, 25 minutes, 24 secondspop open like what do you mean like yeah let's look at it right now and they're surprised that I am going I'm going to
1:25:311 hour, 25 minutes, 31 secondsgo look at individual traces um and we always it always 100% of the
1:25:381 hour, 25 minutes, 38 secondstime learn a lot and figure out what the problem is. And so, um, I think people just don't know how powerful looking at
1:25:461 hour, 25 minutes, 46 secondsthe data is like we showed on this podcast. I would agree with that.
1:25:501 hour, 25 minutes, 50 secondsThose are the top two. Okay. Is there anything else or those are those are the ones like solve those problems?
1:25:541 hour, 25 minutes, 54 secondsOh, those are definitely And then I guess the one I would add is there's no one correct way to do evals. There are
1:26:021 hour, 26 minutes, 2 secondsmany incorrect ways of doing evals, but there are also many correct ways of doing it. And you got to think about
1:26:101 hour, 26 minutes, 10 secondswhere you are at with your product, how many how much resources you have, um, and figure out the plan that works best
1:26:181 hour, 26 minutes, 18 secondsfor you. It'll always involve some form of error analysis as we showed today, but how you operationalize those metrics is going to change based on where you're at.
1:26:281 hour, 26 minutes, 28 secondsAmazing. Okay. What are a couple just tips and tricks you want to leave people with as they start on their eval journey or just try to get better at something they're already doing?
1:26:371 hour, 26 minutes, 37 secondsSo tip number one is just don't be alarmed or don't you know be scared of
1:26:451 hour, 26 minutes, 45 secondslooking at your data. The process we try to make it as structured as possible.
1:26:491 hour, 26 minutes, 49 secondsThere are inevitably you know questions that are going to come up. That's totally fine. You might feel like you're not doing it perfectly. That's also
1:26:581 hour, 26 minutes, 58 secondsfine. The goal is not to do eval perfectly. It's to actionably improve your product. And we guarantee you no matter what you do, you're doing parts
1:27:071 hour, 27 minutes, 7 secondsof these process. You're going to find ways of actionable improvement. And then you're going to iterate on your own process from there. The other tip that I
1:27:141 hour, 27 minutes, 14 secondswould say is we're very pro- AI. Use LLM to help you organize any thoughts that you have throughout this entire process.
1:27:241 hour, 27 minutes, 24 secondsSo this could be everything ranging from like initial product requirements, right? Figure out how to organize them
1:27:311 hour, 27 minutes, 31 secondsuh for yourself, figure out how to improve on that product requirements doc based on the open codes that you've created, right? Like don't be afraid to
1:27:391 hour, 27 minutes, 39 secondsuse AI in ways that you know present information better for you.
1:27:441 hour, 27 minutes, 44 secondsSweet. So don't be scared. Uh use LMS as much as you can throughout the process, but not to replace yourself.
1:27:511 hour, 27 minutes, 51 secondsRight. Okay. Great. Still jobs. Great. Hello. Yeah, let me actually share my screen.
1:27:571 hour, 27 minutes, 57 secondsSo, when I show something, so to piggyback off what Treya said is if you heard any phrase in this podcast,
1:28:061 hour, 28 minutes, 6 secondsyou've probably heard look at your data more than anything else. And so, it's so important that we teach that you should
1:28:141 hour, 28 minutes, 14 secondscreate your own tools to make it as easy as possible. So, I showed you some tools when we're going through the live example of like how to annotate data.
1:28:221 hour, 28 minutes, 22 secondsMost of the people I work with, they realize how important this is and they
1:28:291 hour, 28 minutes, 29 secondsvibe code their own tools or they we shouldn't say vibe code. We they just they make their own tools and it's it's
1:28:361 hour, 28 minutes, 36 secondscheaper than ever before because you have AI that can help you and AI is really good at creating simple web
1:28:431 hour, 28 minutes, 43 secondsapplications that can show you data that have, you know, that can write to a database. It's very simple. And so for
1:28:491 hour, 28 minutes, 49 secondsthe nurture boss use case, we wanted to remove all the friction of looking at data. And so what you see here is just
1:28:581 hour, 28 minutes, 58 secondssome screenshots of uh what the application that they created looks like. It's just okay. They
1:29:061 hour, 29 minutes, 6 secondshave the different channels, voice, email, text. Um they have the different threads. They hid the system prompt by default. Little quality of life
1:29:151 hour, 29 minutes, 15 secondsimprovements. And then they al actually had this axial coding part here where you can see okay in red the count of
1:29:221 hour, 29 minutes, 22 secondsdifferent errors. They automated that part in a nice way and they just they created this within a few hours. Um and
1:29:301 hour, 29 minutes, 30 secondsso it's really hard to have a one-sizefits-all thing for looking at your data. You don't have to go here immediately,
1:29:381 hour, 29 minutes, 38 secondsbut something to think about is make it as easy as possible because again, it's the most powerful activity that you can
1:29:461 hour, 29 minutes, 46 secondsengage in. It's the highest ROI activity you can engage in. And so, um, you know, with AI, yeah, just remove all the
1:29:551 hour, 29 minutes, 55 secondsfriction. That's amazing. And again, I think the ROI piece is so important. We haven't even touched on this enough. The goal here is to make your product
1:30:021 hour, 30 minutes, 2 secondsbetter, which will make your business more successful. Like this isn't just a little exercise to catch bugs and things like that. Like this is the way to make
1:30:101 hour, 30 minutes, 10 secondsAI products better because the experience is how users interact with your AI. Absolutely. If any, you know, we teach our students, hey, when you're
1:30:191 hour, 30 minutes, 19 secondsdoing these evals, if you see something that's wrong, just go fix it. Like the whole point is not to have eval suite
1:30:271 hour, 30 minutes, 27 secondswhere you can point at edit it and say oh look at my evals no just fix your application make it better do you know
1:30:341 hour, 30 minutes, 34 secondsif it's obvious do it so totally agree with you amazing how long a question I ask but this is I think something people are thinking about how long do you spend
Chapter 22: The time investment
1:30:421 hour, 30 minutes, 42 secondson this like how long does it usually take to do the first time I can answer for myself for applications that I work with usually I'll spend
1:30:491 hour, 30 minutes, 49 secondsthree to four days really working with whoever to do initial rounds of error analysis, like a lot of labeling, feel like we're in a good place to create the
1:30:581 hour, 30 minutes, 58 secondsspreadsheet that Hamill had and everyone's kind of on board and convinced and even like a few LLM judge evaluators. Um, but this is a onetime
1:31:061 hour, 31 minutes, 6 secondscost. Once I figured out how to integrate that in unit tests or I have like a script that automatically runs it on samples and I will create a cron job
1:31:141 hour, 31 minutes, 14 secondsto just do this every week. I would say it's like I don't know I find myself probably spending more time looking at data because I'm just data hungry like
1:31:221 hour, 31 minutes, 22 secondsthat. I'm so curious. I'm like I've gained so much from this process and it's like put me above and beyond in any
1:31:301 hour, 31 minutes, 30 secondsof my you know collaborations with folks. So, I want to keep doing it, but I don't have to. I would say like maybe 30 minutes a week after that.
1:31:411 hour, 31 minutes, 41 secondsSo, it's a week essentially, a week essentially up front and then like 30 minutes to keep improving and adding to your suite.
1:31:471 hour, 31 minutes, 47 secondsYeah, it's really not that much time. I think people just get overwhelmed by how much time they spend up front and then thinking that they have to keep doing this all the time.
1:31:561 hour, 31 minutes, 56 secondsAmazing. Is there anything else that you wanted to share or leave listeners with?
1:32:001 hour, 32 minutesAnything else you want to kind of double down on as a point before we get to our very exciting lightning round? So I would say this process is a lot of fun
1:32:091 hour, 32 minutes, 9 secondsactually. So it can it's like okay you're looking at data. Oh it sounds like you're annotating things. Okay
1:32:161 hour, 32 minutes, 16 secondsactually like so I was just looking at a client's data yesterday. The same exact process. It's a application that sends
1:32:241 hour, 32 minutes, 24 secondsemails recruiting emails to try to get candidates to apply for a job. and we decided to start looking at traces.
1:32:341 hour, 32 minutes, 34 secondsJump right into it. Hey, let's look at your traces. The we looked at a trace.
1:32:391 hour, 32 minutes, 39 secondsThe first thing I saw was this like email that is worded like given your background blah blah blah
1:32:471 hour, 32 minutes, 47 secondsblah blah. So I asked the person right away and this is where putting your product hat on and just being critical and this is where the fun part is. I said, you know what, I hate this email.
1:32:571 hour, 32 minutes, 57 secondslike do you like the email given your background when and when when I receive a message given your background I just delete that. So I'm like what is this
1:33:051 hour, 33 minutes, 5 secondsgiven your background with machine learning and blah blah I'm like this is a generic thing like so I asked the person like hey you know can we do
1:33:131 hour, 33 minutes, 13 secondsbetter than this like this is kind of like a this is like a sounds like generic recruiting and they're like oh
1:33:211 hour, 33 minutes, 21 secondsyeah maybe yeah like it's the AI because they were like they were proud of it like the AI is doing the right thing is sending this email with the right
1:33:281 hour, 33 minutes, 28 secondsinformation with the right link with the right name everything and so that's where the fun part is is like put your product hat on and get into like is this
1:33:371 hour, 33 minutes, 37 secondsreally good? Something I want to make sure we cover before we get to a very exciting light round is this is just scratching the surface of all the things
Chapter 23: Overview of their comprehensive evals course
1:33:441 hour, 33 minutes, 44 secondsyou need to know to do this well. Uh I think this is the best primer I've ever seen on how to do this well. Nice.
1:33:511 hour, 33 minutes, 51 secondsBut you I think we did it. But you guys teach a course that goes much much deeper for people that really want to get good at this and take this really
1:33:591 hour, 33 minutes, 59 secondsseriously. share what else you teach in the course that we didn't cover and what else you get as a student being part of the the course you teach at Maven.
1:34:071 hour, 34 minutes, 7 secondsYeah, I can talk about the syllabus a little bit and then Haml can talk about all the perks. Um, so we go through a life cycle of error analysis, then
1:34:151 hour, 34 minutes, 15 secondsautomated evaluators, then how to improve your application, like how do you create that flywheel for yourself.
1:34:211 hour, 34 minutes, 21 secondsWe also have a few special topics that we find like pretty much no one has ever heard of or taught before, which is exciting. One is how do you build your
1:34:291 hour, 34 minutes, 29 secondsown interfaces for error analysis. So we kind of go through actual interfaces that we've built and we also live code
1:34:381 hour, 34 minutes, 38 secondsthem on the spot for new data. Um and we show kind of how we use cloud code cursor or whatever we're feeling in the
1:34:461 hour, 34 minutes, 46 secondsmoment that day to build these interfaces. Um and we also talk about kind of broadly cost optimization as well. So, we a couple of people that
1:34:551 hour, 34 minutes, 55 secondsI've worked with um they got to a point where their evals are very good, their product is very good, but it's all very expensive because they're using like
1:35:021 hour, 35 minutes, 2 secondsstate-of-the-art models. So, how can we kind of replace certain uses of the most expensive GPT5 models with, you know, 5
1:35:111 hour, 35 minutes, 11 secondsnano, 4 mini, whatnot, and save a lot of money but still maintain the same quality. So, we also give some tips for
1:35:181 hour, 35 minutes, 18 secondsthat. Um, Haml, you want We also have many perks. Yeah. Talk about the perks. Okay. The perks.
1:35:261 hour, 35 minutes, 26 secondsSo, my favorite perk is there's a60page book that's meticulously written that we've created that walks through the
1:35:341 hour, 35 minutes, 34 secondsentire process in detail of how to do evalu.
1:35:391 hour, 35 minutes, 39 secondsSo, you don't have to sit there and take all these notes. We've done all the hard work for you and we've like documented it in detail.
1:35:491 hour, 35 minutes, 49 secondsum you know and organize things. So that is really useful. Another really interesting thing and something that I
1:35:571 hour, 35 minutes, 57 secondsgot the idea from you Lenny is okay this is an AI course.
1:36:031 hour, 36 minutes, 3 secondsEducation shouldn't be this thing where you you're only watching lectures and doing homework assignments. So students
1:36:101 hour, 36 minutes, 10 secondsshould have access to an AI that also helps them. So what we've done is we've uh you know just like there's the
1:36:181 hour, 36 minutes, 18 secondsLennybot that you have yeah lennybot.com uh we have made the same thing with the
1:36:251 hour, 36 minutes, 25 secondssame software that you're using and we have put everything we've ever said about eval into that. So, every single lesson, every office hours, every
1:36:341 hour, 36 minutes, 34 secondsDiscord chat, any blogs, papers, anything that we've ever said publicly and within our course, we've put it in
1:36:421 hour, 36 minutes, 42 secondsthere and we've tested it with um a bunch of students and they've said it's helpful. Um so, we're giving all
1:36:501 hour, 36 minutes, 50 secondsstudents 10 months free unlimited access to that alongside the course.
1:36:561 hour, 36 minutes, 56 secondsAmazing. And then you'll charge for that later down the road is the idea. I just take one month at a time. I don't know what we're doing.
1:37:031 hour, 37 minutes, 3 secondsEight months and then we'll have to figure it out. I was thinking we should have this whole interview should have just been our bots talking to each other.
1:37:091 hour, 37 minutes, 9 secondsThat's amazing. I I would watch that only for like 10 minutes then I don't know what they're talking about.
1:37:141 hour, 37 minutes, 14 secondsYeah, maybe maybe 30 seconds. Did you guys train it on the voice mode by the way? That's my favorite feature of this of Deli's product. If not, you should do that.
1:37:221 hour, 37 minutes, 22 secondsOh, I think I'm I can't remember. Um I should I should look at it. Definitely sure. Now that we have this podcast episode, you could use this uh content
1:37:301 hour, 37 minutes, 30 secondsto train it. It's 11 laps powered. It's so good. Uh okay. So that's how do they get to I guess that's okay. They get to that once they become a uh they enter
1:37:371 hour, 37 minutes, 37 secondsyour course. So there's no sign up for the course and then you'll get a bunch of emails. Everything will be clear hopefully.
1:37:431 hour, 37 minutes, 43 secondsAmazing. Okay. We also have a discord of all the students who have ever taken the class and that discord is so active
1:37:501 hour, 37 minutes, 50 secondsI I can't go on vacation without getting notified on the plane or bitter sweet bittersweet. Incredible.
Chapter 24: Lightning round and final thoughts
1:37:571 hour, 37 minutes, 57 secondsOkay. Uh with that we've reached our very exciting lightning round. I've got five questions for you. Are you ready? Yes. Let's go.
1:38:051 hour, 38 minutes, 5 secondsLet's do it. Okay. So, I'm going to bounce between you two. Share something if you want. You can pass if you want.
1:38:101 hour, 38 minutes, 10 secondsFirst question. Shrea. What are two or three books that you find yourself recommending most to other people?
1:38:171 hour, 38 minutes, 17 secondsSo I like to recommend a fiction book because life is about more than eval. So recently I
1:38:231 hour, 38 minutes, 23 secondsread Pachenko by uh Ninjan Lee uh really great book and then I also am currently
1:38:321 hour, 38 minutes, 32 secondsreading Apple in China which the name of the author is slipping my mind but this is kind of more of an exposition written
1:38:391 hour, 38 minutes, 39 secondsby a journalist on how Apple did a lot of manufacturing processes in Asia over the last um couple several decades. Very eye opening.
1:38:491 hour, 38 minutes, 49 secondsAmazing. Haml.
1:38:511 hour, 38 minutes, 51 secondsYeah, I have them right here. Uh, so the so I'm a nerd. Okay, so I'm not as cool as RA is. So I actually have like
1:38:591 hour, 38 minutes, 59 secondstextbooks which are like my favorite. So this one is very classic one. Machine learning by Mitchell. Now, it's kind of
1:39:071 hour, 39 minutes, 7 secondstheoretical, but the thing I like about it is it um really drives home the fact that AAM's razor is prevalent not only
1:39:171 hour, 39 minutes, 17 secondsin like science but also in machine learning and AI. So, a lot of times the simplest and also engineering. So like a
1:39:241 hour, 39 minutes, 24 secondslot of times the simpler approach generalizes better. And so that's the thing I kind of internalized deeply from that book. And um also really like this
1:39:341 hour, 39 minutes, 34 secondsone. So another textbook. I told you I'm a nerd. This is like also an very old one. Wow.
1:39:391 hour, 39 minutes, 39 secondsUm, and this is like, you know, nor algorithms and it's just like I really like it because it's just human ingenuity and it's very like lots of clever useful things.
1:39:491 hour, 39 minutes, 49 secondsThey're down the street. Computing. I'm at Berkeley. The people that did that research. Yeah.
1:39:571 hour, 39 minutes, 57 secondsYeah. Textbook authors. Super cool. Oh, man. Nerds. I love it.
1:40:011 hour, 40 minutes, 1 secondOkay, next question. Favorite recent movie or TV show? I'll jump to Haml first.
1:40:061 hour, 40 minutes, 6 secondsOkay. So, I'm a dad of two parents. I have two parents. I don't get to Oh, sorry. Uh, two kids.
1:40:121 hour, 40 minutes, 12 secondsSo, yeah, I'm a dad of two kids and I don't really get the time to watch any TV or movies. So, I watch whatever
1:40:211 hour, 40 minutes, 21 secondsmy kids are watching. So, I've watched Frozen like three times in the last week. Only three? Oh, okay. In the last week.
1:40:261 hour, 40 minutes, 26 secondsOkay. Yeah. So, that's great. That's my Frozen. I love it. Okay. Sure. Yeah.
1:40:321 hour, 40 minutes, 32 secondsYeah. I don't have kids so I can give all these amazing answers actually. So my husband and I have been watching The Wire recently. We never actually saw it
1:40:411 hour, 40 minutes, 41 secondsgrowing up. So we started watching it and it's great.
1:40:461 hour, 40 minutes, 46 secondsI feel like everyone goes through that eventually in their life. They decide I will watch The Wire.
1:40:501 hour, 40 minutes, 50 secondsI know. So we are in that year of your life. I It's great. I It's such a great show. Oh man. And but it's so many episodes and everyone's an hour long.
1:40:581 hour, 40 minutes, 58 secondsI know. We get through like two or three a week. So, so we're very slow.
1:41:031 hour, 41 minutes, 3 secondsWorth it. Okay, next question. Do you have a favorite product you've recently discovered that you really love? And we'll start with Shrea. Yeah, I really like using cursor.
1:41:121 hour, 41 minutes, 12 secondsHonestly, now Cloud Code. Um, I'll I'll say why. So, I think as a I'm a researcher more so than anything else. I
1:41:211 hour, 41 minutes, 21 secondswrite papers, I write code, I build systems, everything. And I I find that like a tool I'm so bullish on AI assisted coding because like I have to
1:41:291 hour, 41 minutes, 29 secondswear a lot of hats all the time. Um and now I can be more ambitious with the things that I build um and write papers about. So I'm super excited about those.
1:41:391 hour, 41 minutes, 39 secondsCursor was my entry point into this. Uh but I'm starting to find myself trying always trying to keep up with all these AI assisted coding tools.
1:41:481 hour, 41 minutes, 48 secondsHaml. Yeah, I really like cloud code and I like it because I feel like the UX is outstanding. Um, there's a lot of love
1:41:561 hour, 41 minutes, 56 secondsthat went into that. Um, it's just it's just really impressive as a terminal application that is that nice.
1:42:041 hour, 42 minutes, 4 secondsIronic that you two both love cloud code when it's just built on vibes.
1:42:091 hour, 42 minutes, 9 secondsI think it's false. It's not just built on vibes. There we go. Okay, two more questions.
1:42:151 hour, 42 minutes, 15 secondsUh Hamill, do you have a favorite life motto that you find yourself using and coming back to in work or in life?
1:42:211 hour, 42 minutes, 21 secondsKeep learning and think like a beginner.
1:42:261 hour, 42 minutes, 26 secondsBeautiful. Shria, I like that. Uh for me, it's to always try to think about the other side's argument. I find myself sometimes just
1:42:351 hour, 42 minutes, 35 secondsencountering arguments on the internet like this recent eval debates and like really think okay put myself in their
1:42:421 hour, 42 minutes, 42 secondsshoes. There's probably a generous take, generous interpretation, and I think we're all much stronger together than if
1:42:491 hour, 42 minutes, 49 secondswe start picking fights. My vision for Evals is not that Hamel and I become billionaires. It is that everyone can build AI products and we're all on the same page.
1:42:591 hour, 42 minutes, 59 secondsSlash Everyone becomes billionaires. Yes. Yes.
1:43:041 hour, 43 minutes, 4 secondsAmazing. Final question. When I have two guests on, I always like to ask this question and I'll start with Hamill.
1:43:101 hour, 43 minutes, 10 secondsWhat's something about Shrea that you like most? What do you like most about Shrea? And I'm going to ask her the same
1:43:161 hour, 43 minutes, 16 secondsquestion in reverse. Yeah, Shrea is one of the wisest people that I know, especially for being so young relative
1:43:251 hour, 43 minutes, 25 secondsto me. I feel like she's like much wiser than I am, honestly. Seriously. Um, she's very grounded and has like a very even perspective on things.
1:43:361 hour, 43 minutes, 36 secondsAnd so I'm just really impressed by that all the time. Sure. Yeah.
1:43:421 hour, 43 minutes, 42 secondsYeah. My favorite thing about Hamill is his energy. I don't know anybody who consistently maintains momentum and
1:43:491 hour, 43 minutes, 49 secondsenergy like Hamill does. Um I often think that like I would start caring much less about Evals if not for Hamill.
1:44:001 hour, 44 minutesAnd uh everyone needs a Haml in their life for sure. M. Oh, well, we all have
1:44:071 hour, 44 minutes, 7 secondsa Haml in our life now. Uh, this was incredible. This was everything I'd hoped it'd be. I feel like this is the most interesting, in-depth uh,
1:44:151 hour, 44 minutes, 15 secondsconsumable uh, primer on emails that I've ever seen. I'm really thankful YouTube made time for this. Uh, two final questions. Where can folks find
1:44:231 hour, 44 minutes, 23 secondsyou? Where can they find the course? And how can listeners be useful to you? Uh, I'll start with Shrea. Yeah. Uh, you can reach me via email.
1:44:311 hour, 44 minutes, 31 secondsIt's on my website. If you Google my name, that is the easiest way to get to my website. You can find the course. If you Google AI evals for engineers and
1:44:401 hour, 44 minutes, 40 secondsproduct managers or just AI evals course, you'll find it. Um, we'll send some links hopefully after this so it's
1:44:471 hour, 44 minutes, 47 secondseasy. And how to be helpful. Two things always for me. One is ask me questions when you have them. I will try to get to them.
1:44:561 hour, 44 minutes, 56 secondsR respond as soon as I can. The other one is tell us your successes. One of the things that keeps us going is somebody tells us like what they
1:45:051 hour, 45 minutes, 5 secondsimplemented or what they did a real case study and Haml and I get so excited from these um and it really keeps us going.
1:45:141 hour, 45 minutes, 14 secondsSo please share. Yeah. Uh it's pretty easy to find me. I'm my website is hamill.dev.
1:45:221 hour, 45 minutes, 22 secondsI'll give you the the link. Um you can find me on social media, LinkedIn, Twitter. Um thing that's most helpful is
1:45:321 hour, 45 minutes, 32 secondsto echo what Shrea said, we would be delighted if we're not the only people teaching evals. We would love other
1:45:381 hour, 45 minutes, 38 secondspeople to teach evals. And so any kind of blog posts, writing especially that as you go
1:45:471 hour, 45 minutes, 47 secondsthrough this and learn this that you want to share, we would be delighted to help reshare that or amplify that.
1:45:541 hour, 45 minutes, 54 secondsAmazing. Very generous. Thank you so much for being here. Uh, I really appreciate it and you guys have a lot going on. So, so thank you.
1:46:011 hour, 46 minutes, 1 secondThanks Lenny for having us and for all the compliments. My pleasure. Bye everyone.
1:46:081 hour, 46 minutes, 8 secondsThank you so much for listening. If you found this valuable, you can subscribe to the show on Apple Podcasts, Spotify, or your favorite podcast app. Also,
1:46:161 hour, 46 minutes, 16 secondsplease consider giving us a rating or leaving a review as that really helps other listeners find the podcast. You can find all past episodes or learn more about the show at lennispodcast.com.