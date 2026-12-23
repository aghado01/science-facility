# chat-export-vocabulary.ps1 — the one exclusion vocabulary for every client
#
# The -Exclude options name what to leave out of an export in one
# client-neutral terminology. Each option has a single meaning; each client
# maps its own records onto it. An option a client never produces is still
# valid for that client and removes nothing, so one -Exclude list means the
# same thing whichever client is exported.
#
# Every runner and renderer validates -Exclude against ChatExportExclude and
# defaults to its model-feeding profile. The agent-facing wrapper scripts bind
# their parameters before they load this file, so they forward -Exclude only
# when it is given and the library validates it. Add or change an option here,
# then update the client mapping below.
#
# CLIENT MAPPING (what each option removes, per client)
#
#   option            Claude Code                  Codex                         Grok
#   ----------------  ---------------------------  ----------------------------  ---------------------
#   thinking          thinking blocks              reasoning items               reasoning text
#   commentary        narration (thinking blocks   assistant messages in the     (none: no commentary
#                     on staysIfReplyIsCut records) commentary phase              phase)
#   tool-calls        tool_use + matched result    tool calls + matched output   tool calls + results
#   tool-results      the result inside each call  the output inside each call   the result inside each call
#   subagents         subagent transcript turns    sub-agent activity markers    subagent records
#   synthetic         harness-written user         user-role context the client  synthetic records
#                     records (notifications,      injected: AGENTS.md, envi-    (synthetic_reason)
#                     side-session notices,        ronment, skills, app pages,
#                     command output)              turn notices (reason = its
#                                                  content kind)
#   timestamps        times in speaker headers     times in speaker headers      times in speaker headers
#   session-markers   session/depth comments       (none: no session markers)    (none)
#                     (Diarized, Dialogue)
#   exchange-markers  xid comments per exchange    xid comments per exchange     xid comments per exchange
#
# Codex conversations imported from Claude Code map onto the same options:
# their flattened tool blocks are tool-calls/tool-results, text before the
# turn's final reply is commentary, and Claude's harness records are synthetic,
# by the rules in claude-export/claude-harness.ps1.
#
# Not an option: a human's own words are always kept, including messages sent
# while the assistant was working. Every client records those as interjection
# records inside the turn's exchange, rendered as "(mid-turn)" blocks between
# what the assistant said before and after them.

class ChatExportExclude : System.Management.Automation.IValidateSetValuesGenerator
{
    # Option -> client-neutral meaning, in canonical order.
    static [System.Collections.Specialized.OrderedDictionary] $Meanings = [ordered]@{
        'thinking'         = "the assistant's private reasoning"
        'commentary'       = 'progress notes the assistant showed while working, before its reply'
        'tool-calls'       = 'tool invocations, with their results'
        'tool-results'     = 'tool results only; the calls stay when tool-calls is kept'
        'subagents'        = 'work done by delegated agents'
        'synthetic'        = 'input the client or harness wrote in the user role: notifications, injected context, command output'
        'timestamps'       = 'times in speaker headers'
        'session-markers'  = 'comments marking session or segment boundaries'
        'exchange-markers' = 'comments marking each exchange id'
    }

    # Every option, in canonical order.
    static [string[]] Options() { return [string[]]@([ChatExportExclude]::Meanings.Keys) }

    # The default model-feeding profile: prompts and replies only, so every
    # option is excluded.
    static [string[]] ModelFeeding() { return [ChatExportExclude]::Options() }

    [string[]] GetValidValues() { return [ChatExportExclude]::Options() }
}
