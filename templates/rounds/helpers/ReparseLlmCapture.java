import com.meetus.llm.LlmResponseParser;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The offline re-parse of the captured vendor responses.
 *
 * <p>This program calls NO vendor. It reads the responses the vendor already
 * gave (the capture files) and hands every one of them to the real parser of
 * the project, {@code LlmResponseParser}. The number it prints is therefore the
 * number the running service would have produced for those very responses.
 *
 * <p>It answers one question per capture file: how many field records does the
 * service really get out of this response, and what happens when the repair of
 * the malformed keys is left out.
 *
 * <p>The counts are printed in {@code key=value} lines, in ASCII only, so a
 * report can quote them without guessing what they mean.
 */
public final class ReparseLlmCapture {

    private static final Pattern FIELD_KEY = Pattern.compile("\"field\"\\s*:\\s*\"([^\"]*)\"");

    public static void main(String[] args) throws Exception {
        if (args.length < 1) {
            System.out.println("usage: ReparseLlmCapture <capture-dir>");
            System.exit(2);
        }
        Path dir = Path.of(args[0]);
        if (!Files.isDirectory(dir)) {
            System.out.println("capture-dir-missing path=" + dir);
            System.exit(2);
        }
        List<Path> files = new ArrayList<>();
        try (var stream = Files.list(dir)) {
            stream.filter(p -> p.getFileName().toString().startsWith("capture-"))
                    .filter(p -> p.getFileName().toString().endsWith(".json"))
                    .sorted()
                    .forEach(files::add);
        }
        if (files.isEmpty()) {
            System.out.println("no-capture-files path=" + dir);
            System.exit(1);
        }

        int totalElems = 0;
        int totalNull = 0;
        Map<String, Set<String>> fieldSets = new LinkedHashMap<>();

        for (Path file : files) {
            String body = Files.readString(file);
            String content = extractContent(body);
            String repaired = LlmResponseParser.extractJsonArray(content);
            String unrepaired = extractWithoutKeyRepair(content);
            int rawFieldKeys = countOccurrences(content, "\"field\"");
            int embeddedQuote = countOccurrences(content, "=\"");

            String name = file.getFileName().toString();
            if (repaired == null) {
                totalNull++;
                System.out.println(name + " contentLen=" + content.length()
                        + " rawFieldKeys=" + rawFieldKeys
                        + " withRepair=null"
                        + " withoutRepair=" + (unrepaired == null ? "null" : "elems:" + countTopLevelObjects(unrepaired))
                        + " embeddedQuote=" + embeddedQuote);
                continue;
            }
            int elems = countTopLevelObjects(repaired);
            int fields = countOccurrences(repaired, "\"field\"");
            totalElems += elems;
            Set<String> names = new LinkedHashSet<>();
            Matcher matcher = FIELD_KEY.matcher(repaired);
            while (matcher.find()) {
                names.add(matcher.group(1));
            }
            if (fields > 0) {
                fieldSets.put(name, names);
            }
            System.out.println(name + " contentLen=" + content.length()
                    + " rawFieldKeys=" + rawFieldKeys
                    + " withRepair=elems:" + elems
                    + " withoutRepair=" + (unrepaired == null ? "null" : "elems:" + countTopLevelObjects(unrepaired))
                    + " embeddedQuote=" + embeddedQuote
                    + " distinctFields=" + names.size());
        }

        System.out.println("TOTAL files=" + files.size()
                + " withRepairElems=" + totalElems
                + " unparsedFiles=" + totalNull
                + " fieldArrayFiles=" + fieldSets.size());

        if (fieldSets.size() == 2) {
            var entries = fieldSets.entrySet().iterator();
            Map.Entry<String, Set<String>> first = entries.next();
            Map.Entry<String, Set<String>> second = entries.next();
            Set<String> onlyFirst = new LinkedHashSet<>(first.getValue());
            onlyFirst.removeAll(second.getValue());
            Set<String> onlySecond = new LinkedHashSet<>(second.getValue());
            onlySecond.removeAll(first.getValue());
            int common = first.getValue().size() - onlyFirst.size();
            System.out.println("FIELDSET a=" + first.getKey() + " b=" + second.getKey()
                    + " common=" + common
                    + " onlyA=" + onlyFirst.size()
                    + " onlyB=" + onlySecond.size());
            System.out.println("FIELDSET onlyA-names=" + String.join(",", onlyFirst));
            System.out.println("FIELDSET onlyB-names=" + String.join(",", onlySecond));
        } else if (fieldSets.size() != 0) {
            System.out.println("FIELDSET field-array-files=" + fieldSets.size() + " (no pair to compare)");
        }
    }

    /**
     * The extraction of the parser with the repair of the malformed keys left
     * out. It is the same steps as {@code LlmResponseParser.extractJsonArray}
     * minus the repair step, so the difference between the two numbers is the
     * contribution of the repair alone.
     */
    private static String extractWithoutKeyRepair(String content) {
        String text = LlmResponseParser.stripThinking(content);
        if (text == null || text.isBlank()) {
            return null;
        }
        if (text.contains("```")) {
            text = text.replaceAll("```[a-zA-Z]*\\s*", "").trim();
        }
        int start = text.indexOf('[');
        if (start < 0) {
            return null;
        }
        int end = matchingEnd(text, start);
        if (end < 0) {
            return null;
        }
        return text.substring(start, end + 1);
    }

    private static int matchingEnd(String text, int start) {
        int depth = 0;
        boolean inString = false;
        boolean escape = false;
        for (int i = start; i < text.length(); i++) {
            char c = text.charAt(i);
            if (escape) {
                escape = false;
                continue;
            }
            if (c == '\\') {
                escape = true;
                continue;
            }
            if (c == '"') {
                inString = !inString;
                continue;
            }
            if (inString) {
                continue;
            }
            if (c == '[') {
                depth++;
            } else if (c == ']') {
                depth--;
                if (depth == 0) {
                    return i;
                }
            }
        }
        return -1;
    }

    /** The number of objects at the top level of a JSON array text. */
    private static int countTopLevelObjects(String array) {
        int depth = 0;
        int count = 0;
        boolean inString = false;
        boolean escape = false;
        for (int i = 0; i < array.length(); i++) {
            char c = array.charAt(i);
            if (escape) {
                escape = false;
                continue;
            }
            if (c == '\\') {
                escape = true;
                continue;
            }
            if (c == '"') {
                inString = !inString;
                continue;
            }
            if (inString) {
                continue;
            }
            if (c == '{') {
                if (depth == 0) {
                    count++;
                }
                depth++;
            } else if (c == '}') {
                depth--;
            }
        }
        return count;
    }

    /**
     * The captured content of the response, read out of the capture file
     * without any JSON library: the capture is a vendor response whose body
     * is one long string.
     */
    private static String extractContent(String body) {
        int key = body.indexOf("\"content\"");
        if (key < 0) {
            return "";
        }
        int colon = body.indexOf(':', key);
        if (colon < 0) {
            return "";
        }
        int open = body.indexOf('"', colon + 1);
        if (open < 0) {
            return "";
        }
        StringBuilder text = new StringBuilder();
        for (int i = open + 1; i < body.length(); i++) {
            char c = body.charAt(i);
            if (c == '\\') {
                char next = body.charAt(++i);
                switch (next) {
                    case 'n' -> text.append('\n');
                    case 't' -> text.append('\t');
                    case 'r' -> text.append('\r');
                    case 'b' -> text.append('\b');
                    case 'f' -> text.append('\f');
                    case 'u' -> {
                        text.append((char) Integer.parseInt(body.substring(i + 1, i + 5), 16));
                        i += 4;
                    }
                    default -> text.append(next);
                }
                continue;
            }
            if (c == '"') {
                break;
            }
            text.append(c);
        }
        return text.toString();
    }

    private static int countOccurrences(String text, String token) {
        int count = 0;
        int index = 0;
        while ((index = text.indexOf(token, index)) >= 0) {
            count++;
            index += token.length();
        }
        return count;
    }
}
